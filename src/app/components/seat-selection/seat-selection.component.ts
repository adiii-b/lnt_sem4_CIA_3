import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { BookingService } from '../../services/booking.service';
import { TheatreService } from '../../services/theatre.service';
import { MovieService } from '../../services/movie.service';
import { Seat } from '../../models/seat.interface';
import { Showtime } from '../../models/showtime.interface';
import { Movie } from '../../models/movie.interface';
import { Theatre } from '../../models/theatre.interface';
import { Booking } from '../../models/booking.interface';
import { of, forkJoin } from 'rxjs';
import { timeout, catchError, finalize } from 'rxjs/operators';

// localStorage key used to persist held seat info across reloads
const HOLD_STORAGE_KEY = 'seatly_held_seats';

@Component({
  selector: 'app-seat-selection',
  standalone: true,
  imports: [CommonModule, RouterLink, MatButtonModule, MatIconModule, MatSnackBarModule],
  templateUrl: './seat-selection.component.html',
  styleUrl: './seat-selection.component.css'
})
export class SeatSelectionComponent implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private bookingService = inject(BookingService);
  private theatreService = inject(TheatreService);
  private movieService = inject(MovieService);
  private snackBar = inject(MatSnackBar);
  private cdr = inject(ChangeDetectorRef);

  showtime: Showtime | undefined;
  movie: Movie | undefined;

  rows: string[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  seatsPerRow: number = 8;
  seatLayout: Seat[][] = [];

  // ── Feature 4: Seat Hold ──────────────────────────────────
  /** How long a seat is held before auto-releasing (seconds). */
  readonly HOLD_DURATION_SECONDS = 120;

  /** Seats currently held by the user. Replaces 'selectedSeats' in booking flow. */
  heldSeats: Seat[] = [];

  /** Seconds remaining until the earliest held seat expires. Drives the UI countdown. */
  holdSecondsRemaining: number = 0;

  /** setInterval reference for the 1-second countdown tick. */
  private holdInterval: any = null;
  // ─────────────────────────────────────────────────────────

  totalPrice: number = 0;

  // Feature 3: Smart Seat Recommendation
  suggestedSeats: Set<Seat> = new Set();
  numSeatsToSuggest: number = 2;

  // Debugging / loading state
  debugShowtimeId: number = 0;
  debugMovieId: number = 0;
  isLoading = true;
  errorMessage = '';

  private fallbackTimer: any;

  // ── Lifecycle ─────────────────────────────────────────────

  ngOnInit(): void {
    // Subscribe to route params to handle navigation changes (Angular component reuse)
    this.route.paramMap.subscribe(params => {
      this.resetState();

      this.debugShowtimeId = Number(params.get('showtimeId'));
      this.debugMovieId = Number(params.get('movieId'));

      console.log('SeatSelection: Route changed', { showtimeId: this.debugShowtimeId, movieId: this.debugMovieId });

      this.loadData();
    });
  }

  /** Release all holds and stop the timer when leaving the page. */
  ngOnDestroy(): void {
    this.releaseAllHolds();
  }

  // ── State Management ──────────────────────────────────────

  resetState() {
    // Release any active holds before resetting (also stops the interval)
    this.releaseAllHolds();

    this.showtime = undefined;
    this.movie = undefined;
    this.seatLayout = [];
    this.heldSeats = [];
    this.totalPrice = 0;
    this.suggestedSeats = new Set();
    this.isLoading = true;
    this.errorMessage = '';
    if (this.fallbackTimer) clearTimeout(this.fallbackTimer);
  }

  // ── Data Loading ──────────────────────────────────────────

  loadData() {
    console.log('SeatSelection: Init', { showtimeId: this.debugShowtimeId, movieId: this.debugMovieId });

    forkJoin({
      movie: this.movieService.getMovieById(this.debugMovieId).pipe(
        timeout(3000),
        catchError(err => {
          console.error('SeatSelection: Error loading movie', err);
          return of(undefined);
        })
      ),
      showtime: this.theatreService.getShowtime(this.debugShowtimeId).pipe(
        timeout(3000),
        catchError(err => {
          console.error('SeatSelection: Error loading showtime', err);
          return of(undefined);
        })
      )
    }).pipe(
      finalize(() => { this.cdr.detectChanges(); })
    ).subscribe(({ movie, showtime }) => {

      if (movie) {
        this.movie = movie;
      } else {
        console.warn('SeatSelection: Movie missing, creating fallback');
        this.movie = this.createFallbackMovie();
      }

      if (showtime) {
        this.showtime = showtime;
      } else {
        console.warn('SeatSelection: Showtime missing, using fallback');
        this.showtime = this.createFallbackShowtime();
      }

      this.isLoading = false;
      this.generateSeatLayout(this.showtime?.price || 300, this.showtime?.id || this.debugShowtimeId);

      // Restore any previously held seats from localStorage
      this.restoreHolds();
    });

    // NUCLEAR FALLBACK: Force load after 1 second if still loading
    this.fallbackTimer = setTimeout(() => {
      if (this.isLoading) {
        console.warn('SeatSelection: NUCLEAR TIMEOUT - Forcing Fallback Data');
        if (!this.movie) this.movie = this.createFallbackMovie(true);
        if (!this.showtime) this.showtime = this.createFallbackShowtime();

        this.isLoading = false;
        this.generateSeatLayout(this.showtime.price, this.showtime.id);
        this.errorMessage = 'Forced by Timeout (API Slow/Failed)';
        this.restoreHolds();
      }
    }, 1000);
  }

  private createFallbackMovie(forced = false): Movie {
    return {
      id: this.debugMovieId || 1,
      title: forced ? 'Forced Fallback Movie' : 'Fallback Movie',
      description: 'Description unavailable',
      rating: 0,
      duration: '2h 00m',
      genre: ['N/A'],
      posterUrl: 'https://via.placeholder.com/300x450',
      backdropUrl: '',
      cast: [],
      releaseDate: '',
      language: 'English'
    };
  }

  createFallbackShowtime(): Showtime {
    return {
      id: this.debugShowtimeId || 999,
      movieId: this.debugMovieId || 1,
      theatreId: 1,
      startTime: new Date().toISOString(),
      screen: 'Screen 1 (Fallback)',
      price: 350,
      seats: []
    };
  }

  // ── Feature 2: Dynamic Row-Based Pricing ──────────────────

  /** Returns ticket price based on row index (0 = front row A, 7 = back row H). */
  getSeatPrice(rowIndex: number): number {
    const totalRows = this.rows.length; // 8
    if (rowIndex < totalRows * 0.25) return 150;       // Front: A, B
    if (rowIndex < totalRows * 0.625) return 200;      // Middle: C, D, E
    return 250;                                         // Back:  F, G, H
  }

  generateSeatLayout(basePrice: number, showtimeId: number) {
    try {
      console.log('SeatSelection: Generating layout', { basePrice, showtimeId });

      let bookedSeats: Seat[] = [];
      try {
        bookedSeats = this.bookingService.getBookedSeats(showtimeId);
      } catch (e) {
        console.error('SeatSelection: Error getting booked seats', e);
        this.errorMessage = 'Error reading bookings: ' + e;
      }

      this.seatLayout = this.rows.map((row, rowIndex) => {
        return Array.from({ length: this.seatsPerRow }, (_, i) => {
          const seatNumber = i + 1;
          const isBooked = bookedSeats.some(s => s.row === row && s.number === seatNumber);
          return {
            row,
            number: seatNumber,
            status: isBooked ? 'booked' : 'available',
            type: row === 'H' ? 'premium' : 'standard',
            price: this.getSeatPrice(rowIndex)
          } as Seat;
        });
      });
      console.log('SeatSelection: Layout generated', this.seatLayout);
    } catch (err: any) {
      console.error('SeatSelection: Critical Error generating layout', err);
      this.errorMessage = 'Layout Error: ' + err.message;
    }
  }

  // ── Seat Interaction ──────────────────────────────────────

  toggleSeat(seat: Seat) {
    // Cannot interact with permanently booked seats
    if (seat.status === 'booked') return;

    // Clear suggestion highlights on any user interaction
    this.suggestedSeats.clear();

    if (seat.status === 'held') {
      // User clicks their own held seat → release it
      this.releaseSeat(seat);
    } else if (seat.status === 'available') {
      // Mark as held and start the hold timer
      seat.status = 'held';
      seat.holdExpiresAt = Date.now() + this.HOLD_DURATION_SECONDS * 1000;
      this.heldSeats.push(seat);
      this.startHoldTimer();
      this.persistHolds();
    }
    // Note: 'selected' is only used by suggestion scoring internals —
    // the user never directly toggles into 'selected' in normal flow.

    this.calculateTotal();
  }

  /** Releases a single held seat back to available. */
  private releaseSeat(seat: Seat) {
    seat.status = 'available';
    seat.holdExpiresAt = undefined;
    this.heldSeats = this.heldSeats.filter(s => s !== seat);
    this.persistHolds();

    // Stop the timer if no more held seats remain
    if (this.heldSeats.length === 0) {
      this.stopHoldTimer();
    }
  }

  /** Releases ALL held seats and stops the timer (called on destroy / route change). */
  releaseAllHolds() {
    this.heldSeats.forEach(seat => {
      seat.status = 'available';
      seat.holdExpiresAt = undefined;
    });
    this.heldSeats = [];
    this.holdSecondsRemaining = 0;
    this.stopHoldTimer();
    this.clearPersistedHolds();
  }

  calculateTotal() {
    this.totalPrice = this.heldSeats.reduce((sum, seat) => sum + seat.price, 0);
  }

  // ── Feature 4: Hold Timer ─────────────────────────────────

  /** Starts the 1-second countdown interval (idempotent — won't double-start). */
  startHoldTimer() {
    if (this.holdInterval) return; // already running

    this.updateCountdown();        // immediate first tick

    this.holdInterval = setInterval(() => {
      this.tickHoldTimer();
      this.cdr.detectChanges();    // ensure Angular picks up interval changes
    }, 1000);
  }

  /** Stops and clears the interval. */
  private stopHoldTimer() {
    if (this.holdInterval) {
      clearInterval(this.holdInterval);
      this.holdInterval = null;
    }
    this.holdSecondsRemaining = 0;
  }

  /** Called every second. Releases expired seats and refreshes the countdown. */
  private tickHoldTimer() {
    this.releaseExpiredSeats();
    this.updateCountdown();
  }

  /** Scans held seats; releases any whose holdExpiresAt has passed. */
  private releaseExpiredSeats() {
    const now = Date.now();
    const expired = this.heldSeats.filter(s => (s.holdExpiresAt ?? 0) <= now);

    if (expired.length > 0) {
      expired.forEach(seat => {
        seat.status = 'available';
        seat.holdExpiresAt = undefined;
      });
      this.heldSeats = this.heldSeats.filter(s => (s.holdExpiresAt ?? 0) > now);
      this.calculateTotal();
      this.persistHolds();

      if (expired.length > 0) {
        this.snackBar.open(
          `${expired.length} seat(s) released — hold expired!`,
          'OK',
          { duration: 4000 }
        );
      }
    }

    // Stop the interval when nothing is left
    if (this.heldSeats.length === 0) {
      this.stopHoldTimer();
    }
  }

  /** Sets holdSecondsRemaining to the time until the earliest-expiring held seat. */
  private updateCountdown() {
    if (this.heldSeats.length === 0) {
      this.holdSecondsRemaining = 0;
      return;
    }
    const now = Date.now();
    const earliestExpiry = Math.min(...this.heldSeats.map(s => s.holdExpiresAt ?? now));
    this.holdSecondsRemaining = Math.max(0, Math.ceil((earliestExpiry - now) / 1000));
  }

  /** Converts a seconds value to a MM:SS display string. */
  formatCountdown(seconds: number): string {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  // ── localStorage Persistence (optional) ───────────────────

  /** Saves held seat keys to localStorage so a page reload can restore them. */
  private persistHolds() {
    try {
      const payload = this.heldSeats.map(s => ({
        row: s.row,
        number: s.number,
        holdExpiresAt: s.holdExpiresAt
      }));
      localStorage.setItem(HOLD_STORAGE_KEY, JSON.stringify(payload));
    } catch { /* localStorage unavailable in some contexts — silently skip */ }
  }

  /** On init, restores non-expired held seats from localStorage. */
  private restoreHolds() {
    try {
      const raw = localStorage.getItem(HOLD_STORAGE_KEY);
      if (!raw) return;

      const saved: { row: string; number: number; holdExpiresAt: number }[] = JSON.parse(raw);
      const now = Date.now();

      saved.forEach(entry => {
        if (entry.holdExpiresAt <= now) return; // already expired — skip

        // Find the matching seat in the layout and mark it as held
        const seat = this.seatLayout
          .flat()
          .find(s => s.row === entry.row && s.number === entry.number);

        if (seat && seat.status === 'available') {
          seat.status = 'held';
          seat.holdExpiresAt = entry.holdExpiresAt;
          this.heldSeats.push(seat);
        }
      });

      if (this.heldSeats.length > 0) {
        this.calculateTotal();
        this.startHoldTimer();
      }
    } catch { /* malformed data — ignore */ }
  }

  /** Clears localStorage hold data. */
  private clearPersistedHolds() {
    try { localStorage.removeItem(HOLD_STORAGE_KEY); } catch { }
  }

  // ── Feature 3: Smart Seat Recommendation ─────────────────

  /** Returns a score for a candidate seat. Higher = better recommendation. */
  private scoreSeat(rowIndex: number, colIndex: number): number {
    let score = 0;
    const totalRows = this.seatLayout.length;
    const totalCols = this.seatsPerRow;
    const midRow = (totalRows - 1) / 2;
    const midCol = (totalCols - 1) / 2;

    // Prefer middle rows
    score += (totalRows / 2 - Math.abs(rowIndex - midRow)) * 3;

    // Prefer center columns
    score += (totalCols / 2 - Math.abs(colIndex - midCol)) * 2;

    // Adjacency bonus: prefer seats next to already-held seats
    if (this.heldSeats.length > 0) {
      const isAdjacent = this.heldSeats.some(s => {
        const sRowIdx = this.rows.indexOf(s.row);
        const sColIdx = s.number - 1;
        return sRowIdx === rowIndex && Math.abs(sColIdx - colIndex) === 1;
      });
      if (isAdjacent) score += 10;
    }

    // Isolation penalty: subtract score if all neighbors are unavailable
    const neighborOffsets = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    const hasAvailableNeighbor = neighborOffsets.some(([dr, dc]) => {
      const nr = rowIndex + dr;
      const nc = colIndex + dc;
      if (nr < 0 || nr >= totalRows || nc < 0 || nc >= totalCols) return false;
      return this.seatLayout[nr][nc].status === 'available';
    });
    if (!hasAvailableNeighbor) score -= 5;

    return score;
  }

  /** Highlights top N available seats as suggestions (does NOT hold them). */
  suggestSeats() {
    this.suggestedSeats.clear();

    const N = this.heldSeats.length > 0 ? this.heldSeats.length : this.numSeatsToSuggest;

    const candidates: { seat: Seat; score: number }[] = [];
    this.seatLayout.forEach((row, rowIndex) => {
      row.forEach((seat, colIndex) => {
        if (seat.status === 'available') {
          candidates.push({ seat, score: this.scoreSeat(rowIndex, colIndex) });
        }
      });
    });

    candidates.sort((a, b) => b.score - a.score);
    candidates.slice(0, N).forEach(c => this.suggestedSeats.add(c.seat));
  }

  // ── Booking ───────────────────────────────────────────────

  proceedToBooking() {
    if (this.heldSeats.length === 0) {
      this.snackBar.open('Please select at least one seat', 'Close', { duration: 3000 });
      return;
    }

    if (this.movie && this.showtime) {
      const booking: Booking = {
        id: Math.random().toString(36).substr(2, 9),
        userId: 'guest-user',
        movie: this.movie,
        theatre: {
          id: this.showtime.theatreId,
          name: 'Mock Theatre',
          location: 'Mock Location',
          facilities: [],
          image: ''
        } as Theatre,
        showtimeId: this.showtime.id,
        seats: this.heldSeats,       // held seats become the booking's seats
        totalAmount: this.totalPrice,
        bookingDate: new Date().toISOString(),
        status: 'confirmed'
      };

      // Stop the hold timer — booking is confirmed (seats are now booked by service)
      this.stopHoldTimer();
      this.clearPersistedHolds();

      this.bookingService.setBooking(booking);
      this.router.navigate(['/summary']);
    } else {
      console.error('Proceed failed: Missing data', { movie: this.movie, showtime: this.showtime });
      this.snackBar.open(
        'Error: Movie or Showtime data not loaded properly. Please refresh.',
        'Close',
        { duration: 5000 }
      );
    }
  }

  getSelectedSeatsString(): string {
    return this.heldSeats.map(s => `${s.row}${s.number}`).join(', ');
  }

  forceRetry() {
    console.warn('SeatSelection: Force Retry Triggered');
    this.resetState();
    this.loadData();
  }
}
