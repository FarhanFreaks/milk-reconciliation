import { DailyRoundService } from './dailyRoundService.js';
import { RoundPacketService, expectedPackets, sameExpectedPackets, totalMl } from './roundPacketService.js';
import { AccessPolicy, notFound } from './accessPolicy.js';
import { withTransaction } from '../db/transaction.js';
import { AppError } from '../utils/errors.js';
import { fields, integer, rule } from '../utils/masterValidation.js';
import { positiveId, invalid } from '../utils/authValidation.js';

const sections = ['entries', 'extraSaleItems', 'extraSalesNote', 'returnItems', 'returnEntered'];
const inconsistent = () => rule('PACKET_REQUIREMENT_MISSING', 'Historical round data is inconsistent.');
const selections = items => items.map(({ presetId, quantityCount }) => ({ presetId, quantityCount }));

export class OwnerCorrectionService extends DailyRoundService {
  reviewableRound(id, body, requiredStatus) {
    new AccessPolicy(this.db).ownerBooth(this.user, this.scope.boothId, { write: true });
    const round = this.repository.findById(positiveId(id));
    if (!round) throw notFound();
    this.readDate(round.delivery_date);
    const territory = this.territory(round.territory_id);
    integer(body.rowVersion, 1);
    if (body.confirm !== true) throw invalid('Explicit confirmation is required.');
    if (round.row_version !== body.rowVersion) {
      throw new AppError('VERSION_CONFLICT', 409, 'Round changed. Reload before editing.', this.state(round, territory));
    }
    if (round.status !== requiredStatus) {
      throw new AppError('ROUND_STATE_INVALID', 409, `Round must be ${requiredStatus}.`);
    }
    return { round, territory };
  }

  reopen(id, body) {
    fields(body, ['rowVersion', 'confirm']);
    return withTransaction(this.db, () => {
      const { round, territory } = this.reviewableRound(id, body, 'submitted');
      const timestamp = this.timestamp();
      this.db.prepare(`
        UPDATE daily_rounds
        SET status = 'reopened', reopened_by_user_id = ?, reopened_at = ?,
            updated_at = ?, row_version = row_version + 1
        WHERE workspace_id = ? AND booth_id = ? AND id = ? AND row_version = ?
          AND status = 'submitted'
      `).run(this.user.id, timestamp, timestamp, ...this.repository.scopeArgs, round.id, round.row_version);
      return this.state(this.repository.findById(round.id), territory);
    });
  }

  // Never use today's customer membership or quantity to correct a historical round.
  validateOriginalRoster(round) {
    const customers = this.repository.roster(round);
    let allocation = 0;
    for (const customer of customers) {
      const packets = this.repository.regularPackets(round, customer.customerId);
      this.validateSnapshots(packets);
      if (!packets.length || totalMl(packets) !== customer.regularQuantityMl) throw inconsistent();
      allocation += customer.regularQuantityMl;
    }
    if (allocation !== round.allocated_ml) throw inconsistent();
  }

  validateSnapshots(items) {
    const seen = new Set();
    for (const item of items) {
      const preset = this.repository.preset(item.presetId);
      if (!preset || seen.has(item.presetId) || preset.product_name !== item.productName ||
          preset.pack_size_ml !== item.unitVolumeMl || !Number.isSafeInteger(item.quantityCount) ||
          item.quantityCount < 1 || item.lineTotalMl !== item.unitVolumeMl * item.quantityCount) {
        throw inconsistent();
      }
      seen.add(item.presetId);
    }
  }

  packetTotals(round, packets, proposal, body) {
    this.validateOriginalRoster(round);
    const validatedEntries = packets.validateEntries(proposal.entries.map(entry => ({
      customerId: entry.customerId, packetItems: selections(entry.packetItems),
    })));
    if (!Object.hasOwn(body, 'entries')) {
      const saved = this.repository.absences(round);
      for (const entry of validatedEntries) {
        const old = saved.find(item => item.customer_id === entry.customerId);
        const volume = totalMl(entry.packetItems);
        if (!old || old.undelivered_ml !== volume || old.regular_quantity_ml_snapshot !== entry.regularQuantityMl ||
            old.absence_type !== (volume === entry.regularQuantityMl ? 'full' : 'partial')) throw inconsistent();
      }
    }
    proposal.entries = validatedEntries;
    this.validateSnapshots(proposal.extraSales);
    proposal.extraSales = packets.validateExtraSales(selections(proposal.extraSales), proposal.entries);
    const expected = expectedPackets(proposal.entries, proposal.extraSales);
    if (expected === null) throw rule('EXTRA_SALE_EXCEEDS_UNDELIVERED', 'Correct extra sales before confirming.');
    if ((Object.hasOwn(body, 'entries') || Object.hasOwn(body, 'extraSaleItems')) &&
        !Object.hasOwn(body, 'returnItems') && body.returnEntered !== true) {
      const previous = expectedPackets(packets.currentEntries(), this.repository.extraSales(round));
      if (!sameExpectedPackets(previous, expected)) {
        throw rule('RETURN_RECHECK_REQUIRED', 'Reconfirm actual returned milk before submitting.');
      }
    }
    return {
      undeliveredMl: totalMl(proposal.entries.flatMap(entry => entry.packetItems)),
      extraSalesMl: totalMl(proposal.extraSales),
      expectedReturnMl: totalMl(expected),
    };
  }

  legacyTotals(round, body) {
    if (Object.hasOwn(body, 'entries') || Object.hasOwn(body, 'extraSaleItems')) {
      throw rule('PACKET_REQUIREMENT_MISSING', 'Legacy absence and extra-sale quantities cannot be changed without verified original packets.');
    }
    const absences = this.repository.absences(round);
    this.validateSnapshots(this.repository.returns(round));
    if (absences.some(entry => !Number.isSafeInteger(entry.undelivered_ml) || entry.undelivered_ml <= 0 ||
        entry.undelivered_ml > entry.regular_quantity_ml_snapshot ||
        entry.absence_type !== (entry.undelivered_ml === entry.regular_quantity_ml_snapshot ? 'full' : 'partial'))) {
      throw inconsistent();
    }
    const undeliveredMl = absences.reduce((sum, entry) => sum + entry.undelivered_ml, 0);
    if (undeliveredMl !== round.total_undelivered_ml || undeliveredMl > round.allocated_ml ||
        round.extra_sales_ml > undeliveredMl || round.expected_return_ml !== undeliveredMl - round.extra_sales_ml ||
        !round.return_entered || round.actual_return_ml !== totalMl(this.repository.returns(round)) ||
        round.difference_ml !== round.actual_return_ml - round.expected_return_ml ||
        round.reconciliation_status !== (round.difference_ml === 0 ? 'matched' : 'mismatch')) throw inconsistent();
    return { undeliveredMl, extraSalesMl: round.extra_sales_ml, expectedReturnMl: round.expected_return_ml };
  }

  correct(id, body) {
    fields(body, ['rowVersion', 'confirm'], sections);
    return withTransaction(this.db, () => {
      const { round, territory } = this.reviewableRound(id, body, 'reopened');
      // Legacy records retain their aggregate quantities. Return lines and notes may still be corrected.
      const legacy = round.quantity_mode === 'legacy';
      const legacyTotals = legacy ? this.legacyTotals(round, body) : null;
      const packets = new RoundPacketService(this.db, this.repository, round, { historicalCorrection: true });
      const proposal = packets.proposedState(body);
      const totals = legacyTotals ?? this.packetTotals(round, packets, proposal, body);
      if (!proposal.returnEntered) throw rule('RETURN_NOT_ENTERED', 'Enter actual returns before confirming.');
      this.validateSnapshots(proposal.returns);
      const actualReturnMl = totalMl(proposal.returns);
      const differenceMl = actualReturnMl - totals.expectedReturnMl;
      const timestamp = this.timestamp();
      if (Object.hasOwn(body, 'entries')) packets.replaceAbsences(proposal.entries, timestamp);
      if (Object.hasOwn(body, 'extraSaleItems')) packets.replaceExtraSales(proposal.extraSales);
      if (Object.hasOwn(body, 'returnItems')) packets.replaceReturns(proposal.returns);
      // Keep original submission metadata. The correction actor and timestamp are separate.
      const updated = this.db.prepare(`
        UPDATE daily_rounds
        SET status = 'submitted', total_undelivered_ml = ?, extra_sales_ml = ?, extra_sales_note = ?,
            expected_return_ml = ?, return_entered = 1, return_recheck_required = 0, actual_return_ml = ?, difference_ml = ?,
            reconciliation_status = ?, corrected_by_user_id = ?, corrected_at = ?,
            updated_at = ?, row_version = row_version + 1
        WHERE workspace_id = ? AND booth_id = ? AND id = ? AND row_version = ? AND status = 'reopened'
      `).run(totals.undeliveredMl, totals.extraSalesMl, proposal.note, totals.expectedReturnMl,
        actualReturnMl, differenceMl, differenceMl === 0 ? 'matched' : 'mismatch', this.user.id,
        timestamp, timestamp, ...this.repository.scopeArgs, round.id, round.row_version);
      if (updated.changes !== 1) throw new Error('Concurrent correction.');
      return this.state(this.repository.findById(round.id), territory);
    });
  }
}
