import { Pipe, PipeTransform } from '@angular/core';
import { Movie } from '../models/movie.interface';

@Pipe({
    name: 'movieFilter',
    standalone: true
})
export class MovieFilterPipe implements PipeTransform {
    transform(movies: Movie[] | null, query: string): Movie[] {
        if (!movies) return [];
        if (!query || query.trim() === '') return movies;

        const lowerQuery = query.trim().toLowerCase();

        return movies.filter(movie => {
            const titleMatch = movie.title.toLowerCase().includes(lowerQuery);
            const genreMatch = movie.genre.some(g => g.toLowerCase().includes(lowerQuery));
            return titleMatch || genreMatch;
        });
    }
}
