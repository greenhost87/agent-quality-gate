declare namespace JSX {
  interface Element {
    type: string;
  }

  interface IntrinsicElements {
    img: { src: string; alt: string };
  }
}
