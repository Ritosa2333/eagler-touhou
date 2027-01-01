import './room-presentation.css';
export function DifficultyLabel({name, className}: {name: string; className?: string; assetUrl?(path: string): string}) {
  return <span className={className ? `difficulty-label ${className}` : "difficulty-label"} data-difficulty={name.toLowerCase()}>{name}</span>;
}
