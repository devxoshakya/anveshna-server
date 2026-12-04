import type {
  AniListMedia,
  AniListMediaBasic,
  AniListMediaDetail,
  AniListPage,
  HomeFeed,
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

export const detailMedia: AniListMediaDetail = {
  ...media,
  synonyms: ["Frieren at the Funeral"],
  endDate: { year: 2024, month: 3, day: 22 },
  source: "MANGA",
  countryOfOrigin: "JP",
  favourites: 100000,
  tags: [
    {
      id: 1,
      name: "Magic",
      description: "Magic is central.",
      category: "Theme-Arts",
      rank: 95,
      isGeneralSpoiler: false,
      isMediaSpoiler: false,
      isAdult: false,
    },
  ],
  studios: {
    edges: [
      {
        isMain: true,
        node: {
          id: 11,
          name: "MADHOUSE",
          siteUrl: "https://anilist.co/studio/11",
        },
      },
    ],
  },
  relations: {
    edges: [
      {
        relationType: "SEQUEL",
        node: {
          id: 180000,
          idMal: 60000,
          title: {
            romaji: "Frieren Season 2",
            english: "Frieren Season 2",
            native: null,
            userPreferred: "Frieren Season 2",
          },
          coverImage: {
            extraLarge: "https://img/s2-xl.jpg",
            large: "https://img/s2.jpg",
            color: "#111111",
          },
          bannerImage: null,
          type: "ANIME",
          format: "TV",
          status: "RELEASING",
          episodes: 12,
          season: "WINTER",
          seasonYear: 2026,
          startDate: { year: 2026, month: 1, day: 5 },
          averageScore: 88,
          popularity: 10,
        },
      },
    ],
  },
  characters: {
    pageInfo: { hasNextPage: true },
    edges: [
      {
        role: "MAIN",
        node: {
          id: 1,
          name: {
            full: "Frieren",
            native: "フリーレン",
            alternative: ["Frieren the Slayer"],
          },
          image: {
            large: "https://img/frieren.jpg",
            medium: "https://img/frieren-m.jpg",
          },
          description: "An elf mage.",
          siteUrl: "https://anilist.co/character/1",
        },
        voiceActors: [
          {
            id: 2,
            name: { full: "Atsumi Tanezaki", native: "種﨑敦美" },
            image: { large: "https://img/va.jpg" },
            languageV2: "Japanese",
          },
        ],
      },
    ],
  },
  recommendations: {
    nodes: [
      {
        rating: 100,
        mediaRecommendation: {
          id: 200000,
          idMal: 70000,
          title: {
            romaji: "Violet Evergarden",
            english: "Violet Evergarden",
            native: null,
            userPreferred: "Violet Evergarden",
          },
          coverImage: {
            extraLarge: "https://img/ve-xl.jpg",
            large: "https://img/ve.jpg",
            color: "#222222",
          },
          bannerImage: null,
          type: "ANIME",
          format: "TV",
          status: "FINISHED",
          episodes: 13,
          season: "WINTER",
          seasonYear: 2018,
          startDate: { year: 2018, month: 1, day: 11 },
          averageScore: 86,
          popularity: 20,
        },
      },
    ],
  },
  externalLinks: [
    {
      id: 3,
      url: "https://frieren-anime.jp",
      site: "Official Site",
      type: "INFO",
    },
  ],
  streamingEpisodes: basicMedia.streamingEpisodes,
  rankings: [
    {
      rank: 1,
      type: "RATED",
      allTime: true,
      season: null,
      year: null,
      context: "highest rated",
    },
  ],
};

const page = (currentPage = 1): AniListPage => ({
  media: [media],
  pageInfo: {
    currentPage,
    hasNextPage: true,
    lastPage: 5,
    perPage: 20,
    total: 100,
  },
});

export const homeFeed: HomeFeed = {
  trending: page(1),
  popular: page(1),
  topRated: page(1),
  topAiring: page(1),
  upcoming: page(1),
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
