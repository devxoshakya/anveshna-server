import type {
  AniListCompactMedia,
  AniListCompactPage,
  AniListDetailMedia,
  AniListExpandedMedia,
  AniListExpandedPage,
  AniListMedia,
  AniListMediaBasic,
  AniListPage,
  AniListTopAiringMedia,
  AniListUpcomingMedia,
} from "../src/services/anilist";
import type { SiteIds } from "../src/providers/mapper";
import type {
  AnikotoEpisode,
  AnikotoServer,
  AnikotoStream,
} from "../src/providers/anikoto";
import type { MegaPlayStream } from "../src/providers/megaplay";
import type { MalEpisode, MalMetadata } from "../src/providers/mal";
import type { TmdbEpisodeData } from "../src/providers/tmdb";

export const media: AniListMedia = {
  id: 154587,
  idMal: 52991,
  title: {
    romaji: "Sousou no Frieren",
    english: "Frieren: Beyond Journey's End",
    native: "葬送のフリーレン",
    userPreferred: "Sousou no Frieren",
  },
  description: "A story.<br><br>(Source: Crunchyroll)",
  coverImage: {
    extraLarge: "https://img/extra-large.jpg",
    large: "https://img/large.jpg",
    color: "#e4a15d",
  },
  bannerImage: "https://img/banner.jpg",
  type: "ANIME",
  format: "TV",
  status: "FINISHED",
  season: "FALL",
  seasonYear: 2023,
  startDate: { year: 2023, month: 9, day: 29 },
  episodes: 28,
  duration: 24,
  averageScore: 91,
  meanScore: 90,
  popularity: 450000,
  genres: ["Adventure", "Drama", "Fantasy"],
  isAdult: false,
  nextAiringEpisode: null,
  trailer: { id: "abc", site: "youtube", thumbnail: "https://img/thumb.jpg" },
  siteUrl: "https://anilist.co/anime/154587",
};

export const basicMedia: AniListMediaBasic = {
  ...media,
  streamingEpisodes: [
    {
      title: "Episode 1 - The Journey's End",
      thumbnail: "https://img/ep1.jpg",
      url: "https://crunchyroll.com/frieren/1",
      site: "Crunchyroll",
    },
    {
      title: "Episode 2 - It Didn't Have to Be Magic",
      thumbnail: "https://img/ep2.jpg",
      url: "https://crunchyroll.com/frieren/2",
      site: "Crunchyroll",
    },
  ],
};

export const detailMedia: AniListDetailMedia = {
  ...media,
  endDate: { year: 2024, month: 3, day: 22 },
  countryOfOrigin: "JP",
  studios: {
    edges: [{ node: { name: "MADHOUSE" } }],
  },
  relations: {
    edges: [
      {
        relationType: "SEQUEL",
        node: {
          id: 180000,
          title: {
            romaji: "Frieren Season 2",
            english: "Frieren Season 2",
            userPreferred: "Frieren Season 2",
          },
          coverImage: {
            extraLarge: "https://img/s2-xl.jpg",
            large: "https://img/s2.jpg",
          },
          bannerImage: null,
          format: "TV",
          seasonYear: 2026,
          startDate: { year: 2026, month: 1, day: 5 },
        },
      },
      {
        relationType: "SIDE_STORY",
        node: {
          id: 180001,
          title: {
            romaji: "Frieren Special",
            english: null,
            userPreferred: "Frieren Special",
          },
          coverImage: null,
          bannerImage: null,
          format: "SPECIAL",
          seasonYear: 2024,
          startDate: null,
        },
      },
    ],
  },
  recommendations: {
    nodes: [
      {
        rating: 100,
        mediaRecommendation: {
          id: 200000,
          title: {
            romaji: "Violet Evergarden",
            english: "Violet Evergarden",
            userPreferred: "Violet Evergarden",
          },
          coverImage: {
            large: "https://img/ve.jpg",
            color: "#222222",
          },
          format: "TV",
          status: "FINISHED",
          seasonYear: 2018,
          startDate: { year: 2018, month: 1, day: 11 },
          episodes: 13,
          averageScore: 86,
        },
      },
    ],
  },
  trailer: { id: "abc" },
};

const pageInfo = {
  currentPage: 1,
  hasNextPage: true,
  lastPage: 5,
  perPage: 20,
  total: 100,
};

export const mediaPage: AniListPage = {
  media: [media],
  pageInfo,
};

export const compactMedia: AniListCompactMedia = {
  id: media.id,
  title: {
    english: media.title?.english ?? null,
    romaji: media.title?.romaji ?? null,
    userPreferred: media.title?.userPreferred ?? null,
  },
  coverImage: {
    large: "https://img/large.jpg",
    color: "#e4a15d",
  },
  format: "TV",
  status: "FINISHED",
  seasonYear: 2023,
  startDate: { year: 2023, month: 9, day: 29 },
  episodes: 28,
  averageScore: 91,
};

export const expandedMedia: AniListExpandedMedia = {
  ...compactMedia,
  bannerImage: "https://img/banner.jpg",
  description: "A story.<br><br>(Source: Crunchyroll)",
  genres: ["Adventure", "Drama", "Fantasy"],
  duration: 24,
  season: "FALL",
  nextAiringEpisode: null,
};

export const topAiringMedia: AniListTopAiringMedia = {
  ...expandedMedia,
  status: "RELEASING",
  nextAiringEpisode: { episode: 11 },
};

export const upcomingMedia: AniListUpcomingMedia = {
  ...compactMedia,
  id: 67890,
  status: "NOT_YET_RELEASED",
  season: "WINTER",
  seasonYear: 2027,
  startDate: { year: 2027, month: 1, day: null },
};

export const compactPage: AniListCompactPage = {
  media: [compactMedia],
  pageInfo,
};

export const expandedPage: AniListExpandedPage = {
  media: [expandedMedia],
  pageInfo,
};

export const siteIds: SiteIds = {
  anilistId: 154587,
  malId: 52991,
  title: "Frieren: Beyond Journey's End",
  altTitle: "Sousou no Frieren",
  siteIds: {
    anikoto: "frieren-beyond-journeys-end",
  },
};

export const anikotoEpisodes: AnikotoEpisode[] = [
  { num: 1, id: "anikoto-ep-1", title: "Episode 1" },
  { num: 2, id: "anikoto-ep-2", title: "Episode 2" },
];

export const anikotoServers: AnikotoServer[] = [
  { name: "HD-1", sourceId: "a1", type: "sub" },
  { name: "HD-2", sourceId: "a2", type: "sub" },
  { name: "Dub-1", sourceId: "a3", type: "dub" },
];

export const anikotoStream: AnikotoStream = {
  embedUrl: "https://megaplay.buzz/embed/1",
  m3u8: "https://cdn.example/master.m3u8",
  referer: "https://megaplay.buzz/",
  subtitles: [{ lang: "English", url: "https://cdn.example/en.vtt" }],
  serverName: "HD-1",
  type: "hls",
};

export const malMetadata: MalMetadata = {
  malId: 52991,
  title: "Sousou no Frieren",
  titleEnglish: "Frieren: Beyond Journey's End",
  titleJapanese: "葬送のフリーレン",
  score: 9.3,
  scoredBy: 100000,
  rank: 1,
  episodes: 28,
};

export const malEpisodeRows: MalEpisode[] = [
  {
    number: 1,
    title: "The Journey's End",
    aired: "2023-09-29",
    filler: false,
    recap: false,
  },
];

export const tmdbEpisode: TmdbEpisodeData = {
  title: "The Journey's End",
  description: "Frieren and her party finish their journey.",
  aired: "2023-09-29",
  thumbnail: "https://image.tmdb.org/t/p/w780/still.jpg",
  thumbnailOriginal: "https://image.tmdb.org/t/p/original/still.jpg",
  season: 1,
  episode: 1,
};

export const megaplayStream: MegaPlayStream = {
  embedUrl: "https://megaplay.buzz/stream/mal/52991/1/sub",
  m3u8: "https://cdn.example/megaplay.m3u8",
  referer: "https://megaplay.buzz/",
  subtitles: [{ lang: "English", url: "https://cdn.example/mp-en.vtt" }],
  serverName: "MegaPlay Direct",
  type: "hls",
};
