import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { MovieService } from '../../services/movie.service';
import { Movie } from '../../models/movie.interface';
import { Observable } from 'rxjs';
import { MovieFilterPipe } from '../../pipes/movie-filter.pipe';

@Component({
  selector: 'app-movie-list',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, MatCardModule, MatButtonModule, MovieFilterPipe],
  templateUrl: './movie-list.component.html',
  styleUrl: './movie-list.component.css'
})
export class MovieListComponent implements OnInit {
  private movieService = inject(MovieService);
  movies$!: Observable<Movie[]>;
  searchQuery: string = '';

  ngOnInit(): void {
    this.movies$ = this.movieService.getMovies();
  }
}
