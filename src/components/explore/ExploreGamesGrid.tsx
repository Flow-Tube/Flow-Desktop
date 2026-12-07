import { Link } from 'react-router-dom';
import { TitlePoster } from '../titles/TitlePosterCard';
import { useGridStyle } from '../../lib/useGridColumns';
import type { ExploreGame } from '../../types/video';

/** Gaming's "Top live games": box art that opens each game's channel. */
export function ExploreGamesGrid({ games }: { games: ExploreGame[] }) {
  const gridStyle = useGridStyle({ density: 'dense' });
  return (
    <div className="flow-grid gap-y-4" style={gridStyle}>
      {games.map((game) => (
        <Link
          key={game.channelId}
          to={`/channel/${game.channelId}`}
          className="flex flex-col gap-2 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <TitlePoster src={game.boxArtUrl ?? null} alt={game.title} />
          <span dir="auto" className="line-clamp-2 text-sm font-medium text-chrome-neutral-200">{game.title}</span>
        </Link>
      ))}
    </div>
  );
}
