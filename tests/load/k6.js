
import http from "k6/http";
import { check, sleep } from "k6";
import { Rate } from "k6/metrics";
import exec from "k6/execution";

const rateLimited = new Rate("rate_limited");
const unavailable = new Rate("service_unavailable");

export const options = {
  scenarios: {
    anime_users: {
      executor: "ramping-vus",
      startVUs: 0,

      stages: [
        { duration: "30s", target: 100 },
        { duration: "30s", target: 250 },
        { duration: "1m", target: 690 },
        { duration: "2m", target: 690 },
        { duration: "1m", target: 0 },
      ],

      gracefulRampDown: "0s",
      gracefulStop: "0s",
    },
  },

  discardResponseBodies: true,

  thresholds: {
    http_req_failed: [
      {
        threshold: "rate<0.05",
        abortOnFail: true,
        delayAbortEval: "30s",
      },
    ],

    http_req_duration: [
      {
        threshold: "p(95)<2000",
        abortOnFail: true,
        delayAbortEval: "1m",
      },
    ],

    checks: ["rate>0.95"],

    rate_limited: ["rate<0.02"],
    service_unavailable: ["rate<0.02"],
  },
};

const BASE_URL = (
  __ENV.BASE_URL || "http://localhost:3000"
).replace(/\/$/, "");

const ANIME_IDS = [
  154587,
  21,
  16498,
  1535,
  11061,
  113415,
  151807,
  101922,
];

const SEARCH_QUERIES = [
  "one piece",
  "naruto",
  "bleach",
  "death note",
  "attack on titan",
  "jujutsu kaisen",
  "frieren",
  "chainsaw man",
  "demon slayer",
  "hunter x hunter",
  "solo leveling",
  "dragon ball",
  "blue lock",
  "haikyuu",
  "vinland saga",
];

function pick(items) {
  return items[Math.floor(Math.random() * items.length)];
}

function think(min, max) {
  sleep(min + Math.random() * (max - min));
}

function request(path, name) {
  const response = http.get(`${BASE_URL}${path}`, {
    timeout: "10s",
    tags: {
      name,
      endpoint: name,
    },
  });

  rateLimited.add(response.status === 429);
  unavailable.add(response.status === 503);

  check(response, {
    "status is 200": (r) => r.status === 200,
  });

  // Users slow down or leave on errors.
  if (response.status !== 200) {
    think(15, 30);
    return false;
  }

  return true;
}

function home() {
  return request("/api/home", "Home");
}

function trending() {
  return request("/api/trending", "Trending");
}

function search() {
  const query = encodeURIComponent(pick(SEARCH_QUERIES));

  return request(`/api/search?q=${query}`, "Search");
}

function details() {
  return request(
    `/api/anime/${pick(ANIME_IDS)}`,
    "Anime Details"
  );
}

// 60% — Regular anime watchers
function regularWatcher() {
  // Some returning viewers directly open an anime.
  if (Math.random() < 0.7) {
    if (!home()) return;
    think(3, 10);
  }

  if (Math.random() < 0.3) {
    if (!trending()) return;
    think(5, 15);
  }

  if (!details()) return;

  // Simulate reading anime information.
  think(5, 15);

  // Simulate a viewer watching anime.
  // No episode or stream requests.
  think(120, 300);
}

// 20% — Discovering new anime
function discoveryUser() {
  if (!home()) return;

  think(5, 15);

  if (!trending()) return;

  think(8, 20);

  const count = 2 + Math.floor(Math.random() * 3);

  for (let i = 0; i < count; i++) {
    if (!details()) return;

    think(10, 25);
  }

  think(30, 90);
}

// 15% — Searching for a particular anime
function searchUser() {
  if (Math.random() < 0.5) {
    if (!home()) return;

    think(3, 8);
  }

  if (!search()) return;

  think(3, 10);

  if (Math.random() < 0.25) {
    if (!search()) return;

    think(3, 8);
  }

  if (!details()) return;

  think(90, 240);
}

// 5% — Frequent, active browsers
function heavyBrowser() {
  if (!home()) return;

  think(2, 5);

  if (!trending()) return;

  think(3, 8);

  for (let i = 0; i < 3; i++) {
    if (!search()) return;

    think(2, 5);

    if (!details()) return;

    think(5, 15);
  }

  think(15, 30);
}

export default function () {
  // Distribute initial arrivals to avoid artificial bursts.
  if (exec.vu.iterationInScenario === 0) {
    think(0, 5);
  }

  const persona = exec.vu.idInTest % 100;

  if (persona < 60) {
    regularWatcher();
  } else if (persona < 80) {
    discoveryUser();
  } else if (persona < 95) {
    searchUser();
  } else {
    heavyBrowser();
  }
}
