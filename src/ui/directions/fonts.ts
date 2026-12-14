import { Archivo, IBM_Plex_Mono } from "next/font/google";

/**
 * The typeface, which was the tell.
 *
 * Geist is Vercel's typeface. It ships with their framework, it is the
 * default on their templates, and it is therefore the typeface of almost
 * every site a model has ever generated. Nothing is wrong with it. It just
 * announces what made the page. The owner spotted that before I did.
 *
 * Archivo is Omnibus-Type's grotesque, drawn from American highway and
 * signage lettering — the alphabet already painted on the side of a trailer.
 * It carries a width axis as well as a weight one, so the display type can be
 * genuinely expanded and the running text stay normal, out of one file. That
 * width range is the whole reason it is here: it gives the page typographic
 * range without a second family.
 *
 * IBM Plex Mono takes the figures. Freight is read in columns of numbers and
 * reference codes, and Plex was drawn for exactly that kind of technical
 * setting.
 *
 * Both are self-hosted by next/font — nothing is fetched from Google at run
 * time, so no visitor is announced to a third party for the sake of a font.
 */

export const archivo = Archivo({
  subsets: ["latin"],
  axes: ["wdth"],
  display: "swap",
  variable: "--d-sans",
});

export const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
  variable: "--d-mono",
});

/** Put on the root of any direction that wants them. */
export const typeVars = `${archivo.variable} ${plexMono.variable}`;
