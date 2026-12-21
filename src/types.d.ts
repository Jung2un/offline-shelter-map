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
declare const MapViews: typeof import('./views');
