import { useState, type CSSProperties } from 'react';
import manifest from '../../../config/hero-art.json';
import type { HeroConfig } from '../../domain/types';
import { Crest } from './Crest';
import { sitePath } from '../../sitePath';

interface ArtEntry {
  file: string;
  source: string;
  permission: string;
  position?: string;
  flipRight?: boolean;
}

const artById: Record<string, ArtEntry | undefined> = manifest.heroes;

export function HeroArt({ hero, flip, className = '' }: { hero: HeroConfig; flip?: boolean; className?: string }) {
  const [failedFile, setFailedFile] = useState('');
  const art = artById[hero.id];
  const file = art?.file ?? '';
  const showArt = import.meta.env.MODE !== 'demo' && /^\/heroes\/[\w-]+\.(?:webp|png|jpe?g)$/i.test(file) && file !== failedFile && !!art?.source && !!art?.permission;
  const artClass = showArt ? /\.jpe?g$/i.test(file) ? 'has-art is-poster' : 'has-art' : 'art-missing';
  const style = { '--hero-accent': hero.palette[0], '--hero-shade': hero.palette[1] } as CSSProperties;

  return (
    <div className={`hero-art ${artClass} ${className}`} style={style}>
      {showArt ? (
        <img
          src={sitePath(file)}
          alt={hero.name}
          decoding="async"
          draggable={false}
          className={flip && art?.flipRight ? 'art-flip' : ''}
          style={{ objectPosition: art?.position }}
          onError={() => setFailedFile(file)}
        />
      ) : <><Crest symbol={hero.emblem} /><span className="art-label">{hero.name}</span></>}
    </div>
  );
}
