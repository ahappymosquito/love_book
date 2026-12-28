// Decorative felt orchard backdrop and floating petals behind the 2D companion picker.
import Image from "next/image";
import orchard from "./orchard.webp";
import styles from "./stage.module.css";

export function Meadow() {
  return <div className={styles.meadow} aria-hidden>
    <Image src={orchard} alt="" fill priority unoptimized draggable={false} />
    <i /><i /><i /><i />
  </div>;
}
