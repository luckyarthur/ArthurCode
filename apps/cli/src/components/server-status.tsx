import { useEffect, useState } from "react";
import { TextAttributes } from "@opentui/core";
import { client } from "../lib/client";

export function ServerStatus() {
  const [status, setStatus] = useState("…");

  useEffect(() => {
    const check = () =>
      client.health
        .$get()
        .then((res) => res.json())
        .then((data) => setStatus(data.status))
        .catch(() => setStatus("offline"));

    check();
    const id = setInterval(check, 3000);
    return () => clearInterval(id);
  }, []);

  return <text attributes={TextAttributes.DIM}>server: {status}</text>;
}
