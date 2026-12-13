import { useEffect, useState } from "react";

function App() {
  const [status, setStatus] = useState("Checking server...");

  useEffect(() => {
    fetch("/api/system/health")
      .then((response) => {
        if (!response.ok) throw new Error("Health request failed");
        return response.json();
      })
      .then(({ status }) => {
        if (status !== "ok") throw new Error("Unexpected health response");
        setStatus("Connected");
      })
      .catch(() => setStatus("Backend connection failed"));
  }, []);

  return (
    <main>
      <h1>Milk Reconciliation System</h1>
      <p>Daily Delivery and Return Management</p>
      <p role="status">Backend status: {status}</p>
    </main>
  );
}

export default App;
