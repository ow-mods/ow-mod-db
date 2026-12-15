export interface OutputModManager {
  version: string;
  downloadUrl: string;
  zipDownloadUrl: string;
  installerDownloadUrl: string;
  downloadCount: number;
}

export interface BaseMod {
  name: string;
  uniqueName: string;
  slug: string;
  description: string;
  author: string;
  repo: string;
  latestReleaseDate: string;
  firstReleaseDate: string;
  repoUpdatedAt: string;
  databaseEntryUpdatedAt: string;
  downloadUrl: string;
  downloadCount: number;
  version: string;
  tags: string[];
  thumbnail: {
    main?: string;
    openGraph?: string;
  };
  latestReleaseDescription?: string;
  latestPrereleaseDescription?: string;
  alpha?: boolean;
  required?: boolean;
  utility?: boolean;
  parent?: string;
  recommendedMods?: string[];
  authorDisplay?: string;
  readme?: {
    downloadUrl?: string;
    htmlUrl?: string;
  };
  prerelease?: {
    version: string;
    downloadUrl: string;
    date: string;
  };
  repoVariations?: string[];
}

export interface OutputMod extends BaseMod {
  installCount: number;
  weeklyInstallCount: number;
  monthlyInstallCountWithRequired: number;
}

export type DatabaseOutput = {
  modManager: OutputModManager;
  releases: OutputMod[];
  alphaReleases: OutputMod[];
};
