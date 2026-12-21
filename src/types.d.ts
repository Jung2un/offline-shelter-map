interface Point {
  lat: number;
  lon: number;
}
interface Place extends Point {
  id: string;
  name: string;
  kind: 'mart' | 'shelter' | 'custom';
  address: string;
  region: string;
  district: string;
  underground?: boolean;
  updated?: string;
  status?: string;
  source?: string;
}
interface TransitLine {
  id: string;
  name: string;
  color: string;
}
interface Window {
  Android?: { requestLocation(): void; openExternal(url: string): void };
  webkit?: {
    messageHandlers: {
      location?: { postMessage(value: string): void };
      external?: { postMessage(value: string): void };
    };
  };
  isNativeOfflineApp: boolean;
  receiveLocation(lat: number, lon: number, accuracy: number): void;
  locationFailed(message: string): void;
  setPlaceDrawer(open: boolean, expanded?: boolean): void;
  oldTileSource?: { match(url: URL): Promise<Response | undefined> };
}
declare const Android: Window['Android'];
interface AssetFile {
  path: string;
  bytes: number;
  sha256: string;
}
interface Inventory {
  version: string;
  files: AssetFile[];
  totalBytes: number;
}
interface FileSource {
  match(url: URL): Promise<Response | undefined>;
}
declare const OfflineCore: {
  prefix: string;
  validateManifest(m: unknown): Inventory;
  valid(r: Response | undefined, f: AssetFile): Promise<boolean>;
  prepareFile(
    c: Cache,
    sources: FileSource[],
    url: URL,
    f: AssetFile,
    fetcher: () => Promise<Response>,
  ): Promise<string>;
  reuseSources(version: string): Promise<FileSource[]>;
  activate(m: Inventory): Promise<void>;
  saved(url: string): Promise<Response | undefined>;
  active(): Promise<{ version: string } | null>;
  cacheName(version: string): string;
};
declare const MapViews: typeof import('./views');
