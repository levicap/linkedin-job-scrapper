const axios = require('axios');
const cheerio = require('cheerio');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer');

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

const COOKIES_FILE = path.join(__dirname, 'linkedin-cookies.json');

let browser = null; // Reuse browser instance
let browserPromise = null; // Promise to handle concurrent initialization

// Get or create browser instance (thread-safe)
async function getBrowser() {
  if (browser) {
    return browser;
  }
  
  // If browser is being created, wait for it
  if (browserPromise) {
    return await browserPromise;
  }
  
  // Create new browser instance
  browserPromise = puppeteer.launch({
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-blink-features=AutomationControlled',
      '--disable-dev-shm-usage',
      '--disable-web-security'
    ]
  }).then(b => {
    browser = b;
    browserPromise = null;
    console.log('🌐 Browser instance created');
    return b;
  }).catch(err => {
    browserPromise = null;
    throw err;
  });
  
  return await browserPromise;
}

// Load cookies if available
function loadCookies() {
  try {
    if (fs.existsSync(COOKIES_FILE)) {
      const cookies = JSON.parse(fs.readFileSync(COOKIES_FILE, 'utf8'));
      console.log(`📦 Loaded ${cookies.length} LinkedIn cookies`);
      return cookies;
    }
  } catch (error) {
    console.error('Error loading cookies:', error.message);
  }
  return null;
}

// Convert Puppeteer cookies to axios cookie string
function cookiesToString(cookies) {
  if (!cookies || !Array.isArray(cookies)) return '';
  return cookies
    .map(cookie => `${cookie.name}=${cookie.value}`)
    .join('; ');
}

const savedCookies = loadCookies();
const cookieString = cookiesToString(savedCookies);

const headers = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.5',
  'Accept-Encoding': 'gzip, deflate, br',
  'Connection': 'keep-alive',
  'Upgrade-Insecure-Requests': '1',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
  'Cache-Control': 'max-age=0'
};

// Add cookies to headers if available
if (cookieString) {
  headers['Cookie'] = cookieString;
  console.log('🔐 Using authenticated cookies for requests');
  // Log first few chars to verify format
  console.log('   Cookie preview:', cookieString.substring(0, 100) + '...');
  console.log('   Total cookie length:', cookieString.length);
}

/**
 * Fetch full job details from LinkedIn job URL using Puppeteer
 * This waits for JavaScript to render the content
 */
async function fetchJobDetails(jobUrl) {
  const browser = await getBrowser();
  let page;
  
  try {
    console.log(`      Fetching with Puppeteer: ${jobUrl}`);
    page = await browser.newPage();

    // Set a longer timeout and configure page
    page.setDefaultNavigationTimeout(60000);
    page.setDefaultTimeout(60000);

    // Load cookies if available
    if (savedCookies) {
      await page.setCookie(...savedCookies);
    }

    // Navigate to job page with retry logic
    try {
      await page.goto(jobUrl, {
        waitUntil: 'domcontentloaded', // Changed from networkidle2 for faster loading
        timeout: 60000
      });
    } catch (navError) {
      // If navigation fails, try one more time
      console.log(`      ⚠️ Retry navigation...`);
      await page.goto(jobUrl, {
        waitUntil: 'load',
        timeout: 60000
      });
    }

    // Wait for content to render
    await new Promise(resolve => setTimeout(resolve, 3000));

    // Extract data using page.evaluate
    const jobData = await page.evaluate(() => {
      // Helper to clean text by removing extra whitespace and unwanted content
      const cleanText = (text) => {
        if (!text) return null;
        
        // Find the start of actual content
        let cleaned = text;
        
        // Remove everything before "About the job" or similar markers
        const startMarkers = [
          'About the job',
          'About The Role', 
          'About this role',
          'Job Description',
          '\\$[\\d,]+K?/yr', // Salary indicator
        ];
        
        for (const marker of startMarkers) {
          const regex = new RegExp(marker, 'i');
          const match = cleaned.match(regex);
          if (match && match.index < 1000) {
            cleaned = cleaned.substring(match.index + match[0].length);
            break;
          }
        }
        
        // Remove everything after these markers
        const endMarkers = [
          'About the company',
          'Set alert for similar jobs',
          'Job search faster with Premium',
          'Select language',
          'العربية \\(Arabic\\)', // Language selector
          'Manage your account',
          'LinkedIn Corporation',
          'Privacy & Terms',
        ];
        
        for (const marker of endMarkers) {
          const regex = new RegExp(marker, 'i');
          const match = cleaned.match(regex);
          if (match && match.index > 100) {
            cleaned = cleaned.substring(0, match.index);
            break;
          }
        }
        
        return cleaned
          .replace(/\\s+/g, ' ')  // Normalize whitespace
          .replace(/… more/g, '')
          .trim();
      };

      // Find job description - try specific selectors
      let description = null;
      
      const descriptionSelectors = [
        '.jobs-description-content__text',
        '.jobs-description__content',
        '.show-more-less-html__markup',
        'div[class*="jobs-description"] article',
        'div[class*="jobs-description"] div[class*="__text"]',
        '.description__text',
        'article.jobs-description__container',
      ];

      for (const selector of descriptionSelectors) {
        const el = document.querySelector(selector);
        if (el) {
          const text = el.innerText || el.textContent;
          // Verify it's actually a job description (should be substantial)
          if (text && text.length > 200) {
            description = cleanText(text);
            // Stop at "About the company" section if present
            const companyIndex = description.indexOf('About the company');
            if (companyIndex > 200) {
              description = description.substring(0, companyIndex).trim();
            }
            break;
          }
        }
      }

      // If still not found, try to find the main job details section
      if (!description) {
        const mainContent = document.querySelector('main');
        if (mainContent) {
          // Look for the largest text block inside main
          const textBlocks = Array.from(mainContent.querySelectorAll('div'))
            .map(div => ({
              el: div,
              text: div.innerText || div.textContent,
              childCount: div.children.length
            }))
            .filter(item => item.text && item.text.length > 200 && item.childCount < 20)
            .filter(item => !item.text.includes('Skip to main content'))
            .filter(item => !item.text.includes('Select language'));
          
          if (textBlocks.length > 0) {
            // Sort by text length and take the longest one likely to be description
            textBlocks.sort((a, b) => b.text.length - a.text.length);
            description = cleanText(textBlocks[0].text);
          }
        }
      }

      // Extract salary from page
      const findSalary = () => {
        // Look for salary indicators
        const salaryPatterns = [
          /\$[\d,]+K?\s*(?:\/yr|-|to)\s*\$[\d,]+K?(?:\/yr)?/i,
          /\$[\d,]+(?:,\d{3})*\s*(?:-|to)\s*\$[\d,]+(?:,\d{3})*/i,
        ];
        
        const pageText = document.body.innerText;
        for (const pattern of salaryPatterns) {
          const match = pageText.match(pattern);
          if (match) return match[0];
        }
        
        // Check specific salary elements
        const salaryEl = document.querySelector('[class*="salary"]');
        if (salaryEl) return cleanText(salaryEl.textContent);
        
        return null;
      };

      // Extract job type (Full-time, Part-time, etc.)
      const findJobType = () => {
        const jobTypes = ['Full-time', 'Part-time', 'Contract', 'Temporary', 'Internship', 'Volunteer'];
        const pageText = document.body.innerText;
        
        for (const type of jobTypes) {
          if (pageText.includes(type)) return type;
        }
        return null;
      };

      // Extract posted date
      const findPostedDate = () => {
        const patterns = [
          /Posted\s+(\d+\s+(?:hour|day|week|month)s?\s+ago)/i,
          /Reposted\s+(\d+\s+(?:hour|day|week|month)s?\s+ago)/i
        ];
        
        const pageText = document.body.innerText;
        for (const pattern of patterns) {
          const match = pageText.match(pattern);
          if (match) return match[1];
        }
        return null;
      };

      // Extract number of applicants
      const findApplicants = () => {
        const match = document.body.innerText.match(/(\d+)\s+(?:people\s+)?(?:clicked\s+)?appl(?:y|icants)/i);
        return match ? match[1] : null;
      };

      // Extract seniority level
      const findSeniority = () => {
        const criteriaList = document.querySelector('.job-details-jobs-unified-top-card__job-insight--highlight, .jobs-unified-top-card__job-insight, ul.job-details-jobs-unified-top-card__job-insight-list');
        if (criteriaList) {
          const text = criteriaList.innerText || criteriaList.textContent;
          const seniorityMatch = text.match(/Seniority level[:\s]*(\w+[\s\w]*?)(?:\n|$)/i);
          if (seniorityMatch) return seniorityMatch[1].trim();
        }
        
        // Try alternate approach
        const pageText = document.body.innerText;
        const patterns = [
          /Seniority level[:\s]*(Entry level|Internship|Associate|Mid-Senior level|Director|Executive)/i,
          /(Entry level|Internship|Associate|Mid-Senior level|Director|Executive)\s*(?:position|role)/i
        ];
        
        for (const pattern of patterns) {
          const match = pageText.match(pattern);
          if (match) return match[1];
        }
        return null;
      };

      // Extract employment type/job function
      const findJobFunction = () => {
        const criteriaList = document.querySelector('.job-details-jobs-unified-top-card__job-insight--highlight, .jobs-unified-top-card__job-insight, ul.job-details-jobs-unified-top-card__job-insight-list');
        if (criteriaList) {
          const text = criteriaList.innerText || criteriaList.textContent;
          const functionMatch = text.match(/Job function[:\s]*(.*?)(?:\n|$)/i);
          if (functionMatch) return functionMatch[1].trim();
        }
        return null;
      };

      // Extract industries
      const findIndustries = () => {
        const criteriaList = document.querySelector('.job-details-jobs-unified-top-card__job-insight--highlight, .jobs-unified-top-card__job-insight, ul.job-details-jobs-unified-top-card__job-insight-list');
        if (criteriaList) {
          const text = criteriaList.innerText || criteriaList.textContent;
          const industriesMatch = text.match(/Industries?[:\s]*(.*?)(?:\n|$)/i);
          if (industriesMatch) return industriesMatch[1].trim();
        }
        return null;
      };

      return {
        description,
        salary: findSalary(),
        jobtype: findJobType(),
        posteddate: findPostedDate(),
        applicants: findApplicants(),
        senioritylevel: findSeniority(),
        jobfunction: findJobFunction(),
        industries: findIndustries(),
        detailsfetched: !!description
      };
    });

    // Log extraction results
    console.log(`      ✓ Description: ${jobData.description ? jobData.description.length + ' chars' : 'not found'}`);
    if (jobData.salary) console.log(`      ✓ Salary: ${jobData.salary}`);
    if (jobData.jobtype) console.log(`      ✓ Job Type: ${jobData.jobtype}`);
    if (jobData.applicants) console.log(`      ✓ Applicants: ${jobData.applicants}`);
    if (jobData.senioritylevel) console.log(`      ✓ Seniority: ${jobData.senioritylevel}`);
    if (jobData.industries) console.log(`      ✓ Industries: ${jobData.industries}`);

    await page.close();

    return jobData;

  } catch (error) {
    console.error(`      ❌ Error: ${error.message}`);
    if (page) await page.close().catch(() => {});
    return {
      description: null,
      detailsfetched: false,
      error: error.message
    };
  }
}

/**
 * Scrape company employees using LinkedIn's internal Voyager GraphQL API.
 * Hybrid approach:
 *  1. Puppeteer loads the company people page ONCE to intercept the live
 *     voyagerSearchDashClusters queryId + cookies (no DOM scraping).
 *  2. Axios paginates through ALL results via direct API calls.
 */
async function scrapeCompanyPeople(companyUrl, options = {}) {
  if (!savedCookies || savedCookies.length === 0) {
    return {
      error: 'No authentication cookies. Run "node login.js" first.',
      people: []
    };
  }

  // Extract company slug
  let companySlug = companyUrl.includes('/company/')
    ? companyUrl.split('/company/')[1].split('/')[0].split('?')[0]
    : companyUrl.trim();

  // CSRF token from JSESSIONID
  const jsessionCookie = savedCookies.find(c => c.name === 'JSESSIONID');
  if (!jsessionCookie) {
    return { error: 'JSESSIONID cookie not found. Re-run login.js.', people: [] };
  }
  const csrfToken = jsessionCookie.value.replace(/^"|"$/g, '');

  console.log(`      🔍 API scraping: ${companySlug}`);

  // -----------------------------------------------------------------------
  // Step 1: One Puppeteer page load — intercept the voyagerSearchDashClusters
  //         request to extract BOTH orgId and queryId from the URL.
  // -----------------------------------------------------------------------
  let orgId = null;
  let queryId = null;

  try {
    const b = await getBrowser();
    const pg = await b.newPage();
    await pg.setCookie(...savedCookies);
    await pg.setRequestInterception(true);

    await new Promise((resolve) => {
      let resolved = false;
      const done = () => { if (!resolved) { resolved = true; resolve(); } };

      pg.on('request', req => {
        const url = req.url();
        if (url.includes('voyagerSearchDashClusters') && url.includes('currentCompany')) {
          // Extract queryId
          const qm = url.match(/queryId=([^&]+)/);
          if (qm) queryId = decodeURIComponent(qm[1]);
          // Extract orgId from variables: currentCompany,value:List(XXXXX)
          const om = url.match(/currentCompany,value:List\((\d+)\)/);
          if (om) orgId = om[1];
          done();
        }
        req.continue().catch(() => {});
      });

      pg.goto(`https://www.linkedin.com/company/${companySlug}/people/`, {
        waitUntil: 'load', timeout: 30000
      }).then(async () => {
        // Detect redirect to unavailable company
        const finalUrl = pg.url();
        if (finalUrl.includes('/company/unavailable') || finalUrl.includes('/authwall')) {
          console.error(`      ❌ Company not found on LinkedIn: ${companySlug} (redirected to ${finalUrl})`);
          done();
          return;
        }
        // Scroll down to trigger lazy-loaded people section
        await pg.evaluate(() => window.scrollTo(0, 600)).catch(() => {});
        await new Promise(r => setTimeout(r, 3000));
        if (!orgId) done(); // Still nothing after scroll
      }).catch(() => {});

      // Hard timeout fallback after 35s
      setTimeout(done, 35000);
    });

    await pg.close();
  } catch (e) {
    console.warn(`      ⚠️ Puppeteer intercept failed: ${e.message}`);
  }

  if (!orgId || !queryId) {
    const missing = [!orgId && 'orgId', !queryId && 'queryId'].filter(Boolean).join(', ');
    console.error(`      ❌ Could not capture ${missing} for: ${companySlug}`);
    return { error: `Company not found or page did not load: ${companySlug}`, companySlug, people: [] };
  }

  console.log(`      ✓ orgId=${orgId}  queryId=${queryId}`);

  // -----------------------------------------------------------------------
  // Step 3: Paginate through ALL employees via axios
  // -----------------------------------------------------------------------
  const graphqlHeaders = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'application/vnd.linkedin.normalized+json+2.1',
    'Accept-Language': 'en-US,en;q=0.9',
    'csrf-token': csrfToken,
    'x-restli-protocol-version': '2.0.0',
    'x-li-lang': 'en_US',
    'Cookie': cookieString,
    'Referer': `https://www.linkedin.com/company/${companySlug}/people/`,
  };

  const PAGE_SIZE = 49;
  const people = [];
  const seenUrns = new Set();
  let start = 0;
  let totalExpected = null;
  let pageNum = 0;

  while (true) {
    const variables = `(start:${start},origin:FACETED_SEARCH,query:(flagshipSearchIntent:ORGANIZATIONS_PEOPLE_ALUMNI,queryParameters:List((key:currentCompany,value:List(${orgId})),(key:resultType,value:List(PEOPLE))),includeFiltersInResponse:false),count:${PAGE_SIZE})`;
    const url = `https://www.linkedin.com/voyager/api/graphql?includeWebMetadata=true&variables=${variables}&queryId=${queryId}`;

    console.log(`      📄 Fetching page ${pageNum + 1} (start=${start})...`);

    let data;
    try {
      const res = await axios.get(url, { headers: graphqlHeaders, timeout: 15000 });
      data = res.data;
    } catch (e) {
      console.error(`      ❌ Request failed (${e?.response?.status}): ${e.message}`);
      break;
    }

    // Navigate the response: data.data.data.searchDashClustersByAll
    const clusters = data?.data?.data?.searchDashClustersByAll;
    if (!clusters) {
      console.warn('      ⚠️ Unexpected response structure, stopping pagination');
      break;
    }

    if (totalExpected === null && clusters.paging?.total != null) {
      totalExpected = clusters.paging.total;
      console.log(`      📊 Total members: ${totalExpected}`);
    }

    // Extract entityResultViewModel items from the included array
    const included = data?.included || [];
    const resultItems = included.filter(i =>
      i?.entityUrn?.includes('fsd_entityResultViewModel') &&
      i?.title?.text &&
      i.title.text !== 'LinkedIn Member'
    );

    if (resultItems.length === 0 && pageNum > 0) {
      console.log(`      ✓ No more results at start=${start}`);
      break;
    }

    for (const item of resultItems) {
      const urn = item.entityUrn;
      if (seenUrns.has(urn)) continue;
      seenUrns.add(urn);

      const name = item.title?.text || null;
      const jobTitle = item.primarySubtitle?.text || null;
      const location = item.secondarySubtitle?.text || null;

      // Extract profile URL from navigationUrl (contains /in/{publicId}?...)
      let profileUrl = null;
      const navUrl = item.navigationUrl || item.navigationContext?.url || '';
      const profileMatch = navUrl.match(/linkedin\.com(\/in\/[^?#]+)/);
      if (profileMatch) {
        profileUrl = `https://www.linkedin.com${profileMatch[1]}`;
      }

      // Extract profile image URL
      let imageUrl = null;
      try {
        const artifacts = item.image?.attributes?.[0]?.detailData
          ?.nonEntityProfilePicture?.vectorImage?.artifacts;
        if (Array.isArray(artifacts) && artifacts.length > 0) {
          imageUrl = artifacts[0]?.fileIdentifyingUrlPathSegment || null;
        }
      } catch (_) {}

      people.push({ name, title: jobTitle, location, profileUrl, imageUrl });
    }

    pageNum++;
    start += PAGE_SIZE;

    const clusterElements = clusters.elements || [];
    const clusterItems = clusterElements.flatMap(e => e.items || []);
    if (clusterItems.length < PAGE_SIZE) break;
    if (totalExpected !== null && start >= totalExpected) break;

    await delay(600);
  }

  console.log(`      ✓ Done: ${people.length} people extracted`);

  return {
    companySlug,
    orgId,
    totalFound: people.length,
    totalExpected: totalExpected ?? people.length,
    people,
    authenticated: true,
    method: 'voyager-graphql-api',
  };
}
module.exports = {
  fetchJobDetails,
  scrapeCompanyPeople,
  delay,
  headers,
  closeBrowser: async () => {
    if (browser) {
      await browser.close();
      browser = null;
      console.log('🌐 Browser instance closed');
    }
  }
};
