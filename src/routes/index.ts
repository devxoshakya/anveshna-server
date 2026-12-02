import { Hono } from "hono";
import { animeRoutes } from "./anime.route";
import { homeRoutes } from "./home.route";
import { proxyRoutes } from "./proxy.route";
import { searchRoutes } from "./search.route";
import { trendingRoutes } from "./trending.route";

export const apiRoutes = new Hono();

apiRoutes.route("/home", homeRoutes);
apiRoutes.route("/trending", trendingRoutes);
apiRoutes.route("/search", searchRoutes);
apiRoutes.route("/anime", animeRoutes);
apiRoutes.route("/proxy", proxyRoutes);
