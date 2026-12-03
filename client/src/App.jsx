import { useEffect, useState } from "react";

function App() {
  const [status, setStatus] = useState("Checking server...");

  useEffect(() => {
    fetch("/api/system/health")
      .then((response) => response.json())
      .then((data) => setStatus(data.message))
      .catch(() => setStatus("Backend connection failed"));
  }, []);

  return (
    <main>
      <h1>Milk Reconciliation System</h1>
      <p>Daily Delivery and Return Management</p>
      <h3>Backend Status: {status}</h3>
    </main>
  );
}

export default App;