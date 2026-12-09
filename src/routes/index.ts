import { Hono } from "hono";
import {
  animeRateLimit,
  browseRateLimit,
  proxyRateLimit,
} from "../lib/rate-limit";
import { animeRoutes } from "./anime.route";
import { homeRoutes } from "./home.route";
import { popularRoutes } from "./popular.route";
import { proxyRoutes } from "./proxy.route";
import { searchRoutes } from "./search.route";
import { topRatedRoutes } from "./top-rated.route";
import { trendingRoutes } from "./trending.route";

export const apiRoutes = new Hono();

// Expensive metadata and media routes get a per-client admission limit.
apiRoutes.use("/anime/*", animeRateLimit);
apiRoutes.use("/proxy/*", proxyRateLimit);
// Browse misses fan out to AniList; cached hits are cheap but still counted.
apiRoutes.use("/home", browseRateLimit);
apiRoutes.use("/trending", browseRateLimit);
apiRoutes.use("/popular", browseRateLimit);
apiRoutes.use("/top-rated", browseRateLimit);
apiRoutes.use("/search", browseRateLimit);

apiRoutes.route("/home", homeRoutes);
apiRoutes.route("/trending", trendingRoutes);
apiRoutes.route("/popular", popularRoutes);
apiRoutes.route("/top-rated", topRatedRoutes);
apiRoutes.route("/search", searchRoutes);
apiRoutes.route("/anime", animeRoutes);
apiRoutes.route("/proxy", proxyRoutes);
