export interface Seat {
    row: string;
    number: number;
    status: 'available' | 'held' | 'booked' | 'selected';
    type: 'standard' | 'premium';
    price: number;
    holdExpiresAt?: number; // Unix ms timestamp when this seat's hold expires
}
