// Browser globals the Playwright suites install with page.evaluate: the fake
// File System Access disk, write records and write control.

type FakeDiskEntry = {
  text: string;
  lastModified: number;
  projectJson?: string;
  historyJson?: string;
  attachments?: Record<string, string>;
};

type PortfolioTestWrite = { boardId: string; text: string; attempt?: number };

type PortfolioWriteControl = {
  boardId: string;
  holdWrites: boolean;
  failRemaining: number;
  attempts: number;
  active: number;
  maxActive: number;
  pendingResolvers: (() => void)[];
  pendingReleases?: number;
};

declare global {
  interface Window {
    __portfolioDiskByBoardId: Record<string, FakeDiskEntry>;
    __portfolioFileOpensByBoardId: Record<string, number>;
    __portfolioFileReadsByBoardId: Record<string, number>;
    __portfolioTestWrites: PortfolioTestWrite[];
    __portfolioWriteControl?: PortfolioWriteControl;
    __releaseNextPortfolioWrite?: () => boolean;
    __newProjectWrites: string[];
    __dropTestDataTransfer?: DataTransfer;
    __shortcutImportCalls: number;
    __teamosReconstructV1Board?: (projectJson: string, historyJson: string, attachments: Record<string, string>) => Promise<string>;
  }
}

export {};
