// The two LAN addresses in the Remote Control drawer, and their labels in the three languages of the app, with the words of the drawer's
// Musicians View tab (the `mus…` keys).
// The phone row is the chosen viewer's address. The TV row is the Secondary viewer's address with /tv on the end, because the TV page is
// served on the Secondary port only (electron/remote-view-server.js). Both come from the same status poll, so when the laptop changes
// network adapter (WiFi to cable, say) both rows change together.

const STRINGS = {
  en: {
    phoneLabel: 'Phone / Stage Mirror IP',
    phoneHint: 'For phones and tablets without a QR scanner: type this address in the browser.',
    tvLabel: 'TV IP (Smart TV Projector)',
    tvHint: 'Type this address in a Smart TV or large screen browser on the same WiFi.',
    tvOff: 'Turn on the Secondary viewer to show the TV address.',
    copy: 'Copy',
    copied: 'Copied',
    copyPhone: 'Copy the Phone / Stage Mirror address',
    copyTv: 'Copy the TV address',
    musTab: 'Musicians View (Read-Only)',
    musHelp: 'For the choir and the band: the live lyrics with chords, on their own phones and tablets. They cannot move a slide or change anything.',
    musOn: 'Musicians ON',
    musOff: 'Musicians OFF',
    musTurnOn: 'Turn the Musicians View on to show its QR code.',
    musStarting: 'Starting…',
    musScan: 'Scan with a phone or tablet camera on the same WiFi. The access code is already in it.',
    musLink: 'Musicians link',
    musLinkHint: "Copy it into the group chat. The devices must be on this laptop's WiFi.",
    musCopy: 'Copy the Musicians link',
    musCode: 'Access code',
    musCodeHint: 'Only asked for when the address is typed without the code.',
    musNewCode: 'New code',
    musNewCodeAsk: 'Every musician is disconnected and has to scan the new QR code. Make a new code?',
    musKeepCode: 'Keep this code',
    musOpenPrimary: 'The Primary viewer has no PIN, so anyone on this WiFi who types its address could move the slides.',
    musSetPin: 'Set a PIN',
  },
  tl: {
    phoneLabel: 'IP ng Telepono / Stage Mirror',
    phoneHint: 'Para sa telepono at tablet na walang QR scanner: i-type ang address na ito sa browser.',
    tvLabel: 'TV IP (Smart TV Projector)',
    tvHint: 'I-type ang address na ito sa browser ng Smart TV o malaking screen na nasa parehong WiFi.',
    tvOff: 'Buksan ang Secondary viewer para makita ang address ng TV.',
    copy: 'Kopyahin',
    copied: 'Nakopya',
    copyPhone: 'Kopyahin ang address ng Telepono / Stage Mirror',
    copyTv: 'Kopyahin ang address ng TV',
    musTab: 'Musicians View (Read-Only)',
    musHelp: 'Para sa koro at banda: ang live na lyrics na may chords, sa sarili nilang telepono at tablet. Hindi sila makakapaglipat ng slide o makakapagbago ng kahit ano.',
    musOn: 'Musicians NAKA-ON',
    musOff: 'Musicians NAKA-OFF',
    musTurnOn: 'Buksan ang Musicians View para makita ang QR code nito.',
    musStarting: 'Nagsisimula…',
    musScan: 'I-scan gamit ang camera ng telepono o tablet na nasa parehong WiFi. Kasama na rito ang access code.',
    musLink: 'Link para sa mga musikero',
    musLinkHint: 'Kopyahin ito sa group chat. Dapat nasa WiFi ng laptop na ito ang mga device.',
    musCopy: 'Kopyahin ang link para sa mga musikero',
    musCode: 'Access code',
    musCodeHint: 'Hihingin lang ito kapag tinype ang address nang walang code.',
    musNewCode: 'Bagong code',
    musNewCodeAsk: 'Madidiskonekta ang lahat ng musikero at kailangan nilang i-scan ang bagong QR code. Gumawa ng bagong code?',
    musKeepCode: 'Panatilihin ang code na ito',
    musOpenPrimary: 'Walang PIN ang Primary viewer, kaya maililipat ang mga slide ng sinumang nasa WiFi na ito na mag-type ng address nito.',
    musSetPin: 'Maglagay ng PIN',
  },
  ceb: {
    phoneLabel: 'IP sa Telepono / Stage Mirror',
    phoneHint: 'Para sa telepono ug tablet nga walay QR scanner: i-type kini nga address sa browser.',
    tvLabel: 'TV IP (Smart TV Projector)',
    tvHint: 'I-type kini nga address sa browser sa Smart TV o dakong screen nga anaa sa samang WiFi.',
    tvOff: 'Ablihi ang Secondary viewer aron makita ang address sa TV.',
    copy: 'Kopyaha',
    copied: 'Nakopya',
    copyPhone: 'Kopyaha ang address sa Telepono / Stage Mirror',
    copyTv: 'Kopyaha ang address sa TV',
    musTab: 'Musicians View (Read-Only)',
    musHelp: 'Para sa koro ug banda: ang live nga lyrics nga adunay chords, sa ilang kaugalingong telepono ug tablet. Dili sila makabalhin og slide o makausab og bisan unsa.',
    musOn: 'Musicians NAKA-ON',
    musOff: 'Musicians NAKA-OFF',
    musTurnOn: 'Ablihi ang Musicians View aron makita ang QR code niini.',
    musStarting: 'Nagsugod…',
    musScan: 'I-scan gamit ang camera sa telepono o tablet nga anaa sa samang WiFi. Apil na niini ang access code.',
    musLink: 'Link alang sa mga musikero',
    musLinkHint: 'Kopyaha kini sa group chat. Kinahanglan anaa sa WiFi niining laptop ang mga device.',
    musCopy: 'Kopyaha ang link alang sa mga musikero',
    musCode: 'Access code',
    musCodeHint: 'Pangayoon lang kini kon gi-type ang address nga walay code.',
    musNewCode: 'Bag-ong code',
    musNewCodeAsk: 'Madiskonekta ang tanang musikero ug kinahanglan nilang i-scan ang bag-ong QR code. Maghimo og bag-ong code?',
    musKeepCode: 'Ipabilin kini nga code',
    musOpenPrimary: 'Walay PIN ang Primary viewer, busa makabalhin sa mga slide ang bisan kinsa niini nga WiFi nga mo-type sa address niini.',
    musSetPin: 'Butangi og PIN',
  },
};

/** Looks up `key` in `lang`, falling back to English. */
export function lanT(lang, key) {
  return (STRINGS[lang] ?? STRINGS.en)[key] ?? STRINGS.en[key] ?? key;
}

export const LAN_KEYS = Object.keys(STRINGS.en);
export const LAN_LANGS = Object.keys(STRINGS);

/** The TV page's address on a Secondary viewer address: the same host and port, path /tv. Null when there is no address. */
export function tvUrlFrom(secondaryUrl) {
  if (!secondaryUrl) return null;
  try {
    return new URL('/tv', secondaryUrl).toString();
  } catch {
    return null;
  }
}

/**
 * The drawer's two rows from one status poll: `phone` is the chosen viewer's address while it runs, `tv` the Secondary viewer's /tv page
 * while the Secondary viewer runs (whichever viewer tab is open). Either is null when its viewer is off.
 */
export function lanAddresses(status, role) {
  const viewer = status?.[role];
  const secondary = status?.secondary;
  return {
    phone: viewer?.running ? viewer.url ?? null : null,
    tv: secondary?.running ? tvUrlFrom(secondary.url) : null,
  };
}
