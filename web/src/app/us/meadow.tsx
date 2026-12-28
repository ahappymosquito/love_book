// Layered 2D scenery for the companion picker. Reuse the same small set of vector shapes at every size.
import styles from "./stage.module.css";

export function Meadow() {
  return <div className={styles.meadow} aria-hidden>
    <div className={styles.sun} />
    <svg viewBox="0 0 1000 500" preserveAspectRatio="none">
      <defs>
        <path id="us-cloud" d="M0 50Q2 30 25 33C24 2 64 -12 81 18Q109 9 118 36Q143 34 150 50Z" />
        <g id="us-daisy">
          <path fill="none" stroke="var(--leaf)" strokeWidth="2" d="M0 0q5 11 1 22m2-9Q16 1 15 9Q14 14 3 14" />
          <path fill="currentColor" d="M0-5C-11-15-15-4-8 0C-18 7-5 15 0 6C7 16 17 6 8 0C17-8 6-14 0-5" />
          <circle r="4" fill="var(--gold)" />
        </g>
        <g id="us-bunch">
          <use href="#us-daisy" transform="translate(0 10) rotate(-16) scale(.8)" />
          <use href="#us-daisy" transform="translate(29 0) rotate(8)" color="var(--pink)" />
          <use href="#us-daisy" transform="translate(56 13) rotate(19) scale(.64)" />
        </g>
        <pattern id="us-fence" width="47" height="70" patternUnits="userSpaceOnUse" y="292" fill="var(--cream)">
          <path d="M0 22H47V31H0ZM0 47H47V56H0Z" />
          <path d="M8 70V10L18 1L28 10V70" />
        </pattern>
        <pattern id="us-grass" width="138" height="63" patternUnits="userSpaceOnUse" fill="var(--cream)">
          <path fill="var(--leaf)" d="M4 18l-4-7 7 4 4-8 1 11ZM92 45l-6-8 8 5 6-9-4 12Z" />
          <circle cx="50" cy="52" r="3" /><circle cx="59" cy="48" r="2" />
          <circle cx="119" cy="14" r="2.5" />
        </pattern>
      </defs>
      <g fill="var(--cream)" className={styles.clouds}>
        <use href="#us-cloud" x="-37" y="67" />
        <use href="#us-cloud" transform="translate(335 142) scale(.57)" />
        <use href="#us-cloud" transform="translate(505 42) scale(1.15)" />
        <use href="#us-cloud" transform="translate(853 105) scale(1.3)" />
      </g>
      <path fill="var(--ridge)" d="M0 265Q75 194 170 258T380 248T625 237T850 215T1000 240V500H0Z" />
      <path fill="var(--hill)" d="M0 243Q130 323 273 278T535 285T798 263T1000 267V500H0Z" />
      <path fill="var(--leaf)" opacity=".5" d="M0 284Q50 255 77 299Q121 275 134 314Q218 292 251 330Q270 281 308 300Q355 276 394 319L495 324Q519 268 560 291Q597 223 666 285H1000V410H0Z" />
      <path fill="url(#us-fence)" opacity=".78" d="M0 292H1000V362H0Z" />
      <path fill="var(--lawn)" d="M0 345Q143 311 320 338T636 329T1000 334V500H0Z" />
      <path fill="url(#us-grass)" opacity=".58" d="M0 345H1000V500H0Z" />
      <g color="var(--cream)">
        <use href="#us-bunch" transform="translate(20 362) scale(.64)" />
        <use href="#us-bunch" transform="translate(295 350) scale(.49)" />
        <use href="#us-bunch" transform="translate(564 379) scale(.71)" />
        <use href="#us-bunch" transform="translate(318 437) scale(.52)" />
        <path fill="var(--hill)" d="M0 406Q28 396 37 428Q80 405 91 454Q139 440 158 477Q202 466 233 500H0ZM426 500Q456 471 501 482Q519 437 563 455Q602 405 656 449L1000 394V500Z" />
        <use href="#us-bunch" transform="translate(-8 423) scale(1.38)" />
        <use href="#us-bunch" transform="translate(81 468)" />
        <use href="#us-bunch" transform="translate(494 471) scale(.85)" />
        <use href="#us-bunch" transform="translate(566 452) scale(1.3)" />
      </g>
    </svg>
    <i /><i /><i /><i />
  </div>;
}
