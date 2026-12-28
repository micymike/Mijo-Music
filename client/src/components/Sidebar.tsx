"use client";

import {
  Bot,
  FolderOpen,
  Heart,
  House,
  Info,
  ListMusic,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
} from "lucide-react";
import type { Playlist } from "../utils/library";
import PwaInstallButton from "./PwaInstallButton";

export default function Sidebar({
  activeView,
  activePlaylistId,
  likedCount,
  playlists,
  onHome,
  onSearch,
  onQueue,
  onSound,
  onOpenBot,
  onLiked,
  onPlaylist,
  onNewPlaylist,
  onLocalFiles,
  onSettings,
  onAbout,
}: {
  activeView: string;
  activePlaylistId: string | null;
  likedCount: number;
  playlists: Playlist[];
  onHome: () => void;
  onSearch: () => void;
  onQueue: () => void;
  onSound: () => void;
  onOpenBot: () => void;
  onLiked: () => void;
  onPlaylist: (id: string) => void;
  onNewPlaylist: () => void;
  onLocalFiles: () => void;
  onSettings: () => void;
  onAbout: () => void;
}) {
  return (
    <aside className="side-rail" aria-label="Library navigation">
      <div className="side-brand">
        <span className="side-mark">M</span>
        <div>
          <b>MiJo</b>
          <small>MUSIC</small>
        </div>
      </div>

      <nav className="side-nav" aria-label="Primary">
        <button
          type="button"
          className={activeView === "home" ? "active" : ""}
          aria-current={activeView === "home" ? "page" : undefined}
          onClick={onHome}
        >
          <House size={17} /> <span>Home</span>
        </button>
        <button
          type="button"
          className={activeView === "search" ? "active" : ""}
          aria-current={activeView === "search" ? "page" : undefined}
          onClick={onSearch}
        >
          <Search size={17} /> <span>Search</span>
        </button>
        <button
          type="button"
          className={activeView === "queue" ? "active" : ""}
          aria-current={activeView === "queue" ? "page" : undefined}
          onClick={onQueue}
        >
          <ListMusic size={17} /> <span>Queue</span>
        </button>
        <button
          type="button"
          className={activeView === "sound" ? "active" : ""}
          aria-current={activeView === "sound" ? "page" : undefined}
          onClick={onSound}
        >
          <SlidersHorizontal size={17} /> <span>Sound</span>
        </button>
        <button type="button" onClick={onOpenBot}>
          <Bot size={17} /> <span>MiJo</span>
        </button>
      </nav>

      <div className="side-library-head">
        <span className="eyebrow">YOUR LIBRARY</span>
        <span className="side-library-actions">
          <button
            type="button"
            aria-label="Add local files"
            title="Play audio from your device"
            onClick={onLocalFiles}
          >
            <FolderOpen size={14} />
          </button>
          <button
            type="button"
            aria-label="New playlist"
            title="New playlist"
            onClick={onNewPlaylist}
          >
            <Plus size={15} />
          </button>
        </span>
      </div>

      <div className="side-library-list">
        <button
          type="button"
          className={`side-row ${activeView === "liked" ? "active" : ""}`}
          onClick={onLiked}
        >
          <span className="side-liked-mark">
            <Heart size={13} fill="currentColor" />
          </span>
          <span className="side-row-meta">
            <b>Liked Songs</b>
            <small>
              {likedCount} TRACK{likedCount === 1 ? "" : "S"}
            </small>
          </span>
        </button>
        {playlists.map((playlist) => (
          <button
            key={playlist.id}
            type="button"
            className={`side-row ${
              activeView === "playlist" && activePlaylistId === playlist.id
                ? "active"
                : ""
            }`}
            onClick={() => onPlaylist(playlist.id)}
          >
            <span className="side-playlist-mark">
              <ListMusic size={13} />
            </span>
            <span className="side-row-meta">
              <b title={playlist.name}>{playlist.name}</b>
              <small>
                {playlist.tracks.length} TRACK
                {playlist.tracks.length === 1 ? "" : "S"}
              </small>
            </span>
          </button>
        ))}
      </div>

      <div className="side-foot">
        <PwaInstallButton />
        <button type="button" onClick={onSettings}>
          <Settings size={14} /> <span>Settings</span>
        </button>
        <button type="button" onClick={onAbout}>
          <Info size={14} /> <span>About</span>
        </button>
      </div>
    </aside>
  );
}
