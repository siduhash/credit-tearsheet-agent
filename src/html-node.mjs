// HTML -> lines with cheerio, for Node (CLI and tests). The browser uses html-dom.mjs, which does the same with DOMParser.
import * as cheerio from 'cheerio';
import { textToLines } from './parse.mjs';

const BLOCK_TAGS = ['p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr', 'table', 'center', 'blockquote', 'pre'];

/** HTML -> array of visual lines, with table cells joined by " | " and page-number lines dropped. */
export function htmlToLines(html) {
  const $ = cheerio.load(html);
  $('script,style').remove();
  $('br').replaceWith('\n');
  $('td,th').append(' | ');
  for (const t of BLOCK_TAGS) $(t).append('\n');
  return textToLines($.root().text());
}
