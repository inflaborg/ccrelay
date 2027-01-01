export interface RetentionReport {
  deletedByAge: number;
  deletedByRows: number;
  deletedBySize: number;
  deletedMetrics?: number;
}
export interface StorageSummary {
  count: number;
  oldest: number | null;
  liveBytes?: number;
}
export interface StorageStatus extends StorageSummary {
  history: (RetentionReport & { time: number; manual: boolean })[];
  running: boolean;
}
