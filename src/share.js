// What a shared link shows in Discord and elsewhere: one picture, one line and one description per app and language.
// The pictures are static files, drawn by scripts/share-cards.py from these texts. Run it again after a change here.
export const SHARE = {
  home: { icon: "cat",
    de: { window: "NwebOS", head: "Nils’ Ecke im Internet", size: 68, line: "Projekte, Musik und Geschichten auf einem Desktop.", desc: "Auf meinem Desktop findest du meine Projekte und Geschichten. Bau einen Beat, zeichne auf der Pixelwand oder stöbere im Papierkorb." },
    en: { window: "NwebOS", head: "Nils’ corner of the internet", size: 68, line: "Projects, music and stories on one desktop.", desc: "My desktop is home to my projects and stories. Make a beat, draw on the Pixel Wall or rummage through the Recycle Bin." } },
  portfolio: { icon: "portfolio",
    de: { window: "Projekte", head: "Projekte", line: "Was ich baue, von Card Bound bis zum Minecraft-Server.", desc: "Was ich baue: das Kartenspiel Card Bound, diese Website, Musik und mehr. Mit dem Stand von jedem Projekt." },
    en: { window: "Projects", head: "Projects", line: "What I build, from Card Bound to the Minecraft server.", desc: "What I build: the card game Card Bound, this website, music and more. With the state of every project." } },
  music: { icon: "music",
    de: { window: "Musik", head: "Musik", line: "Tracks und Loops zum Anhören. Oder bau selbst einen Beat.", desc: "Hör dir meine Tracks und Loops an, lade freie Stems herunter oder bau im Browser deinen eigenen Beat." },
    en: { window: "Music", head: "Music", line: "Tracks and loops to play. Or make a beat yourself.", desc: "Listen to my tracks and loops, download free stems or make your own beat in the browser." } },
  blog: { icon: "blog",
    de: { window: "Blog", head: "Blog", line: "Was ich baue, was schiefging und was ich dabei gelernt habe.", desc: "Was ich baue, was schiefging und was ich dabei gelernt habe." },
    en: { window: "Blog", head: "Blog", line: "What I build, what went wrong and what I learned.", desc: "What I build, what went wrong and what I learned." } },
  chirp: { icon: "chirp",
    de: { window: "Chirp", head: "Chirp", line: "Neuigkeiten von der Seite und das Gästebuch.", desc: "Neues von der Website, aus Card Bound und der Musik. Im Gästebuch kannst du mir schreiben." },
    en: { window: "Chirp", head: "Chirp", line: "News from the site, and the guestbook.", desc: "News from the website, Card Bound and the music. You can write to me in the guestbook." } },
  writing: { icon: "writing",
    de: { window: "Texte", head: "Texte", line: "Geschichten von Nils, Kapitel für Kapitel.", desc: "Geschichten von Nils, Kapitel für Kapitel." },
    en: { window: "Writing", head: "Writing", line: "Stories by Nils, chapter by chapter.", desc: "Stories by Nils, chapter by chapter." } },
  soon: { icon: "soon",
    de: { window: "Pixelwand", head: "Pixelwand", line: "Eine gemeinsame Leinwand. Setz ein paar Pixel dazu.", desc: "Eine gemeinsame Leinwand, auf der jeder ein paar Pixel setzt." },
    en: { window: "Pixel Wall", head: "Pixel Wall", line: "A shared canvas. Add a few pixels of your own.", desc: "A shared canvas where everyone sets a few pixels." } },
};
/** Sizes of the share pictures that feeds send as an image enclosure (RSS needs the length). scripts/feed-unit.mjs checks
 * them against the files, so run it after scripts/share-cards.py. */
export const SHARE_BYTES = {
  "chirp-de": 99315, "chirp-en": 97212, "blog-de": 104509, "blog-en": 101075,
  "music-de": 104504, "music-en": 101923, "writing-de": 99258, "writing-en": 100050,
};
