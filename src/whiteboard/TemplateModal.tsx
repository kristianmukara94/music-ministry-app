import { useEffect, type ComponentType } from 'react';
import { BookOpen, Church, FileText, HandCoins, HandHeart, Heart, Megaphone, Music, ScrollText, Users, X, type LucideProps } from 'lucide-react';
import type { SLIDE_TEMPLATES } from '../../shared/whiteboard.js';

export type TemplateId = keyof typeof SLIDE_TEMPLATES;

type Choice = { id: TemplateId; label: string; hint: string; Icon: ComponentType<LucideProps> };

const PARISH: Choice[] = [
  { id: 'parishWelcome', label: 'Pre-Mass Welcome & Silence Reminder', hint: 'Before the entrance hymn', Icon: Church },
  { id: 'parishNotices', label: 'Parish Announcements & Holy Mass Schedule', hint: 'Weekly schedule and notices', Icon: Users },
  { id: 'secondCollection', label: 'Second Collection', hint: 'Purpose and thanks', Icon: HandCoins },
  { id: 'massSponsors', label: 'Mass Sponsors & Thanksgiving', hint: 'Sponsors and intentions', Icon: HandHeart },
  { id: 'oratioImperata', label: 'CBCP Oratio Imperata', hint: 'Paste the official text', Icon: ScrollText },
];

const GENERAL: Choice[] = [
  { id: 'sermon', label: 'Sermon', hint: 'Classic sermon outline', Icon: FileText },
  { id: 'scripture', label: 'Scripture', hint: 'Featured Bible verse', Icon: BookOpen },
  { id: 'announcement', label: 'Announcement', hint: 'Event or news', Icon: Megaphone },
  { id: 'worship', label: 'Worship', hint: 'Worship song or hymn', Icon: Music },
  { id: 'prayer', label: 'Prayer Points', hint: 'Prayer list or requests', Icon: Heart },
];

/** Picks a starting point for a new slide. The choice pre-fills the title and outline, and the slide editor opens on it. */
export function TemplateModal({ onPick, onClose, saveTo }: { onPick: (id: TemplateId) => void; onClose: () => void; /** Where a slide made from a template will be saved. */ saveTo?: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div role="dialog" aria-modal="true" aria-label="Choose template" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 pt-title-bar" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="flex max-h-dialog w-full max-w-2xl flex-col gap-5 overflow-y-auto rounded-xl border border-fg/20 bg-surface p-6 shadow-2xl">
        <header className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-bold tracking-tight text-fg">Choose Template</h2>
            <p className="text-xs text-muted">Every template is editable. Fill in the parts in [brackets].{saveTo ? ` Saves to ${saveTo}.` : ''}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-md border border-fg/20 text-muted hover:text-fg">
            <X size={16} aria-hidden />
          </button>
        </header>
        {(
          [
            ['Philippine parish', PARISH],
            ['General', GENERAL],
          ] as const
        ).map(([heading, choices]) => (
          <section key={heading} aria-label={heading} className="flex flex-col gap-2">
            <h3 className="text-[11px] font-bold tracking-wider text-faint uppercase">{heading}</h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {choices.map(({ id, label, hint, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => onPick(id)}
                  className="flex flex-col items-start gap-3 rounded-lg border border-line bg-panel-2/60 p-4 text-left transition-colors hover:border-accent/40 hover:bg-fg/10"
                >
                  <span className="grid size-10 place-items-center rounded-md border border-accent/30 bg-panel text-accent">
                    <Icon size={18} aria-hidden />
                  </span>
                  <span className="flex flex-col">
                    <span className="text-sm font-bold text-fg">{label}</span>
                    <span className="text-xs text-muted">{hint}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
