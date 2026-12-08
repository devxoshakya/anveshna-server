import http from "k6/http";
import { check, sleep } from "k6";

/**
 * Gradual load test. Run from a separate authorised machine, never on the AMD
 * API host. Start with a short run and watch RSS, swap, CPU steal, 429/503 and
 * p95 latency in Grafana before increasing the stages.
 *
 *   k6 run -e BASE_URL=https://api.example tests/load/k6.js
 */
export const options = {
  stages: [
    { duration: "2m", target: 5 },
    { duration: "5m", target: 10 },
    { duration: "5m", target: 20 },
    { duration: "2m", target: 0 },
  ],
  thresholds: {
    http_req_failed: ["rate<0.05"],
    http_req_duration: ["p(95)<2000"],
  },
};

const BASE_URL = __ENV.BASE_URL || "http://localhost:3000";

const paths = [
  "/api/home",
  "/api/trending",
  "/api/search?q=one",
  "/api/anime/154587",
  "/api/anime/154587/episodes?probe=false",
];

export default function () {
  const path = paths[Math.floor(Math.random() * paths.length)];
  const response = http.get(`${BASE_URL}${path}`);
  check(response, {
    "status is 200 or a controlled 503": (r) =>
      r.status === 200 || r.status === 503,
    "no 5xx other than 503": (r) => r.status !== 500,
  });
  sleep(1);
}
