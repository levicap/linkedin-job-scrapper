const { scrapeJobs } = require('ts-jobspy');
const { fetchJobDetails, scrapeCompanyPeople } = require('./scraper');

module.exports = async function scrapeLinkedIn(query, options = {}) {
  const {
    page = 1,
    limit = 25,
    fetchDetails = true, // Maps to linkedinFetchDescription
    fetchContacts = false, // Fetch company people/contacts
    contactsLimit = 20, // Max contacts per company
    location = '',
    distance = 50,
    hoursOld = null,
    jobType = null,
    isRemote = null
  } = options;

  try {
    // Calculate offset based on page and limit
    const offset = (page - 1) * limit;

    // Build scrapeJobs parameters
    const scrapeParams = {
      siteName: 'linkedin',
      searchTerm: query,
      resultsWanted: limit,
      offset: offset,
      linkedinFetchDescription: fetchDetails, // Fetches full description and direct job URL
      descriptionFormat: 'markdown'
    };

    // Add optional parameters
    if (location) scrapeParams.location = location;
    if (distance) scrapeParams.distance = distance;
    if (hoursOld) scrapeParams.hoursOld = hoursOld;
    if (jobType) scrapeParams.jobType = jobType;
    if (isRemote !== null) scrapeParams.isRemote = isRemote;

    console.log(`Scraping LinkedIn: "${query}" (page ${page}, limit ${limit})`);
    
    const result = await scrapeJobs(scrapeParams);
    
    // Handle the result - scrapeJobs returns an array or might return an object
    let jobs;
    if (Array.isArray(result)) {
      jobs = result;
    } else if (result && typeof result === 'object' && result.jobs) {
      jobs = result.jobs;
    } else {
      console.error('Unexpected result from scrapeJobs:', typeof result, result);
      jobs = [];
    }

    // Debug: log first job to see what fields are available
    if (jobs.length > 0) {
      console.log('First job fields:', Object.keys(jobs[0]));
      console.log('First job sample:', JSON.stringify(jobs[0], null, 2));
    }

    // If fetchDetails is true, scrape full job details from each job URL
    if (fetchDetails && jobs.length > 0) {
      console.log(`Fetching full details for ${jobs.length} jobs...`);
      const BATCH_SIZE = 1; // Process 1 job at a time when using Puppeteer to avoid resource issues
      
      for (let i = 0; i < jobs.length; i += BATCH_SIZE) {
        const batch = jobs.slice(i, i + BATCH_SIZE);
        
        const detailsPromises = batch.map(async (job, batchIndex) => {
          const globalIndex = i + batchIndex;
          try {
            console.log(`  [${globalIndex + 1}/${jobs.length}] Fetching: ${job.jobUrl}`);
            const details = await fetchJobDetails(job.jobUrl);
            Object.assign(job, details);
            console.log(`  [${globalIndex + 1}/${jobs.length}] ✓ ${job.title} - Details fetched: ${details.detailsfetched}`);
          } catch (error) {
            console.error(`  [${globalIndex + 1}/${jobs.length}] ✗ Failed: ${error.message}`);
            job.detailsfetched = false;
            job.fetchError = error.message;
          }
        });
        
        await Promise.all(detailsPromises);
        
        // Delay between batches to avoid rate limiting
        if (i + BATCH_SIZE < jobs.length) {
          await new Promise(resolve => setTimeout(resolve, 2000));
        }
      }
    }

    // If fetchContacts is true, scrape company people for each unique company
    if (fetchContacts && jobs.length > 0) {
      console.log(`Fetching company contacts...`);
      const companyCache = new Map(); // Cache to avoid scraping same company multiple times
      
      for (let i = 0; i < jobs.length; i++) {
        const job = jobs[i];
        
        if (!job.companyUrl) {
          job.contacts = [];
          continue;
        }

        // Extract company slug
        let companySlug = '';
        try {
          if (job.companyUrl.includes('/company/')) {
            companySlug = job.companyUrl.split('/company/')[1].split('/')[0].split('?')[0];
          }
        } catch (e) {
          job.contacts = [];
          continue;
        }

        // Check cache first
        if (companyCache.has(companySlug)) {
          job.contacts = companyCache.get(companySlug);
          console.log(`  [${i + 1}/${jobs.length}] ${job.companyName || job.company}: Using cached contacts (${job.contacts.length})`);
        } else {
          try {
            const result = await scrapeCompanyPeople(companySlug);
            const contacts = result.people || [];
            companyCache.set(companySlug, contacts);
            job.contacts = contacts;
            console.log(`  [${i + 1}/${jobs.length}] ${job.companyName || job.company}: Scraped ${contacts.length} contacts`);
            
            // Delay to avoid rate limiting
            await new Promise(resolve => setTimeout(resolve, 3000));
          } catch (error) {
            console.error(`  [${i + 1}/${jobs.length}] ${job.companyName || job.company}: Failed to scrape contacts - ${error.message}`);
            job.contacts = [];
          }
        }
      }
      
      console.log(`Contacts fetched from ${companyCache.size} unique companies`);
    }

    // Transform ts-jobspy output to match original format
    const transformedJobs = jobs.map(job => {
      // Format location - handle both string and object formats
      let locationStr = '';
      if (typeof job.location === 'string') {
        locationStr = job.location;
      } else if (job.location && typeof job.location === 'object') {
        const parts = [];
        if (job.location.city) parts.push(job.location.city);
        if (job.location.state) parts.push(job.location.state);
        if (job.location.country) parts.push(job.location.country);
        locationStr = parts.join(', ');
      }

      const transformed = {
        source: "LinkedIn",
        title: job.title,
        company: job.companyName || job.company,
        location: locationStr,
        link: job.jobUrl,
        joburldirect: job.jobUrlDirect || null,
        posteddate: job.datePosted,
        isremote: job.isRemote || false,
        jobtype: job.jobType || null,
        companyurl: job.companyUrl || null,
        companyindustry: job.companyIndustry || null
      };

      // Handle salary information
      if (job.compensation) {
        transformed.salary = formatSalary(
          job.compensation.minAmount,
          job.compensation.maxAmount,
          job.compensation.currency,
          job.compensation.interval
        );
        transformed.salarymin = job.compensation.minAmount;
        transformed.salarymax = job.compensation.maxAmount;
        transformed.salarycurrency = job.compensation.currency;
        transformed.salaryinterval = job.compensation.interval;
      } else {
        transformed.salary = job.salary || null; // From detailed scrape
        transformed.salarymin = null;
        transformed.salarymax = null;
        transformed.salarycurrency = null;
        transformed.salaryinterval = null;
      }

      // Add description and details (fetched from detailed scrape if fetchDetails was true)
      transformed.description = job.description || null;
      transformed.workplacetype = job.workplaceType || determineWorkplaceType(job.description, job.isRemote);
      transformed.detailsfetched = job.detailsfetched || false;
      
      // Add additional details from scraper (these are returned in lowercase from fetchJobDetails)
      if (job.jobtype) transformed.jobtype = job.jobtype;
      if (job.senioritylevel) transformed.senioritylevel = job.senioritylevel;
      if (job.industries) transformed.industries = job.industries;
      if (job.jobfunction) transformed.jobfunction = job.jobfunction;
      if (job.applicants) transformed.applicants = job.applicants;
      // These are not in database schema, so keep as-is for reference
      if (job.companySize) transformed.companySize = job.companySize;
      if (job.skills) transformed.skills = job.skills;
      if (job.poster) transformed.poster = job.poster;
      
      // Store company contacts separately (not a database column)
      // Use transformed._contacts to separate from DB fields
      if (job.contacts) {
        transformed._contacts = job.contacts; // underscore prefix = not a DB column
      }

      // Add LinkedIn specific fields
      if (job.jobLevel) {
        transformed.jobLevel = job.jobLevel;
      }

      // Add email if available
      if (job.emails && job.emails.length > 0) {
        transformed.emails = job.emails;
      }

      return transformed;
    });

    return {
      page,
      limit,
      totalResults: transformedJobs.length,
      query,
      jobs: transformedJobs
    };

  } catch (error) {
    console.error("Error scraping LinkedIn with ts-jobspy:", error.message);
    throw error;
  }
};

function formatSalary(min, max, currency, interval) {
  if (!min && !max) return null;
  
  const currencySymbol = currency === 'USD' ? '$' : currency;
  const intervalText = interval ? `/${interval}` : '';
  
  if (min && max) {
    return `${currencySymbol}${min.toLocaleString()} - ${currencySymbol}${max.toLocaleString()}${intervalText}`;
  } else if (min) {
    return `${currencySymbol}${min.toLocaleString()}${intervalText}`;
  } else if (max) {
    return `Up to ${currencySymbol}${max.toLocaleString()}${intervalText}`;
  }
  
  return null;
}

function determineWorkplaceType(description, isRemote) {
  if (isRemote) return "Remote";
  
  if (!description) return null;

  const lowerDesc = description.toLowerCase();
  
  if (lowerDesc.includes("hybrid")) return "Hybrid";
  if (lowerDesc.includes("remote") || lowerDesc.includes("work from home") || lowerDesc.includes("wfh")) {
    return "Remote";
  }
  if (lowerDesc.includes("on-site") || lowerDesc.includes("onsite") || lowerDesc.includes("office")) {
    return "On-site";
  }

  return null;
}