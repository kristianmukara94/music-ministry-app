import { Fragment } from 'react';
import { isScriptureReference } from '../../shared/reading-display.js';

/** A label inside an all-caps style: its Scripture references (the parts between " · ") stay written as references. */
export function KeepReferences({ text }: { text: string }) {
  return text.split(' · ').map((part, i) => (
    <Fragment key={i}>
      {i > 0 && ' · '}
      {isScriptureReference(part) ? <span className="normal-case">{part}</span> : part}
    </Fragment>
  ));
}
