/**
 * Batch scrape LinkedIn company people and export to CSV.
 * Uses scrapeCompanyPeople directly for each URL.
 * Output: companies-people.csv
 */

const { scrapeCompanyPeople, closeBrowser } = require('./scraper');
const fs = require('fs');
const path = require('path');

const COMPANIES = [
  'https://linkedin.com/company/seeyou-plc',
  'https://linkedin.com/company/l5networks',
  'https://www.linkedin.com/company/fibertel',
  'https://linkedin.com/company/click-chat',
  'https://linkedin.com/company/cloudtalk-io',
  'https://linkedin.com/company/zudu-ai',
  'https://linkedin.com/company/voicer-tech',
  'https://linkedin.com/company/pontaltech',
  'https://www.linkedin.com/company/coddera',
  'https://www.linkedin.com/company/wiichat',
  'https://linkedin.com/company/voxera',
  'https://linkedin.com/company/goto',
  'https://linkedin.com/company/sovranai',
  'https://linkedin.com/company/getbots',
  'https://linkedin.com/company/nvoip',
  'https://linkedin.com/company/fortics',
  'https://www.linkedin.com/company/olostecnologia',
  'https://linkedin.com/company/beegol',
  'https://linkedin.com/company/nama-software',
  'https://www.linkedin.com/company/oloshub',
];

const OUTPUT_FILE = path.join(__dirname, 'companies-people.csv');
const DELAY_BETWEEN = 2000; // ms between companies to avoid rate limiting

function escapeCsv(value) {
  if (value == null) return '';
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

async function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function main() {
  const rows = [
    ['company_url', 'name', 'title', 'location', 'profile_url', 'image_url'].join(',')
  ];

  console.log(`\n🚀 Batch scraping ${COMPANIES.length} companies...\n`);

  for (let i = 0; i < COMPANIES.length; i++) {
    const url = COMPANIES[i];
    const slug = url.split('/company/')[1]?.split('/')[0] ?? url;
    console.log(`[${i + 1}/${COMPANIES.length}] ${slug}`);

    let result;
    try {
      result = await scrapeCompanyPeople(url);
    } catch (err) {
      console.error(`  ❌ Fatal: ${err.message}`);
      rows.push([escapeCsv(url), escapeCsv(`ERROR: ${err.message}`), '', '', '', ''].join(','));
      if (i < COMPANIES.length - 1) await delay(DELAY_BETWEEN);
      continue;
    }

    if (result.error) {
      console.warn(`  ⚠ ${result.error}`);
      rows.push([escapeCsv(url), escapeCsv(`${result.error}`), '', '', '', ''].join(','));
    } else {
      const people = result.people || [];
      console.log(`  ✓ ${people.length} visible people (${result.totalExpected ?? '?'} total in LinkedIn)`);

      if (people.length === 0) {
        rows.push([escapeCsv(url), '', '', '', '', ''].join(','));
      } else {
        for (const p of people) {
          rows.push([
            escapeCsv(url),
            escapeCsv(p.name),
            escapeCsv(p.title),
            escapeCsv(p.location),
            escapeCsv(p.profileUrl),
            escapeCsv(p.imageUrl),
          ].join(','));
        }
      }
    }

    if (i < COMPANIES.length - 1) await delay(DELAY_BETWEEN);
  }

  await closeBrowser();

  fs.writeFileSync(OUTPUT_FILE, rows.join('\n'), 'utf8');
  console.log(`\n✅ Done! CSV saved to: ${OUTPUT_FILE}`);
  console.log(`   Total data rows: ${rows.length - 1}`);
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
