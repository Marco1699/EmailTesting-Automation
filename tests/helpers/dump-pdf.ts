import { loadEmailData, getSource } from './source-loader';

/**
 * Reliable email→JSON dump for agent input, from PDF or Figma.
 *
 *   PDF_FILE="pdfs/<file>.pdf"  npm run dump
 *   FIGMA_FILE="<figma-url>"    npm run dump
 *
 * Use this instead of `npx tsx -e "..."` inline scripts: pdfjs-dist does not
 * release the event loop in `-e` mode, so inline dumps hang and print nothing.
 * This script calls process.exit(0) explicitly to terminate cleanly.
 */
(async () => {
  if (!process.env.PDF_FILE && !process.env.FIGMA_FILE) {
    console.error(
      'Define PDF_FILE o FIGMA_FILE. Ej:\n' +
        '  PDF_FILE="pdfs/Test_01.pdf" npm run dump\n' +
        '  FIGMA_FILE="https://www.figma.com/design/KEY/..." npm run dump'
    );
    process.exit(1);
  }
  void getSource();
  const data = await loadEmailData();
  process.stdout.write(JSON.stringify(data, null, 2));
  process.exit(0);
})();
