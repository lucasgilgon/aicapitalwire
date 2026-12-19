import { Inter, Source_Serif_4 } from 'next/font/google';

/**
 * Shared by both editions' root layouts, so English and Spanish pages load
 * the same font files.
 *
 * Serif sets the journalism, sans sets the furniture — kickers, bylines,
 * datelines, navigation. A single geometric sans doing both is what makes a
 * publication read as a product page.
 */
export const serif = Source_Serif_4({
  variable: '--font-serif',
  subsets: ['latin'],
  display: 'swap',
  style: ['normal', 'italic'],
});

export const inter = Inter({ variable: '--font-inter', subsets: ['latin'], display: 'swap' });
