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
  retired?: boolean;
}
