-- DairyTrack STEP-007 | Initial production catalogue only.
-- Preserve existing entries, including inactive/retired records.
INSERT INTO return_product_presets (product_name, pack_size_ml, sort_order, active, created_at) VALUES
    ('Green Magic (GM)', 500, 10, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    ('Delite', 500, 20, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    ('Full Cream Milk (FCM)', 165, 30, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    ('Full Cream Milk (FCM)', 500, 40, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    ('Full Cream Milk (FCM)', 1000, 50, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
ON CONFLICT (product_name, pack_size_ml) DO NOTHING;
