const axios = require("axios");
const cheerio = require("cheerio");

module.exports = async function scrapeLinkedIn(query, options = {}) {
  const {
    page = 1,
    limit = 25,
    fetchDetails = true // Now we'll fetch the full job description
  } = options;

  const start = (page - 1) * limit;
  const searchUrl = `https://www.linkedin.com/jobs/search?keywords=${encodeURIComponent(query)}&start=${start}`;

  try {
    const { data } = await axios.get(searchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
      }
    });
    
    const $ = cheerio.load(data);
    const jobs = [];
    const jobElements = $(".base-card").toArray();

    if (!fetchDetails) {
      // Quick mode - just basic info
      for (const el of jobElements) {
        const title = $(el).find(".base-search-card__title").text().trim();
        const company = $(el).find(".base-search-card__subtitle").text().trim();
        const location = $(el).find(".job-search-card__location").text().trim();
        const link = $(el).find("a.base-card__full-link").attr("href");
        const salary = $(el).find(".job-search-card__salary-info").text().trim();
        const time = $(el).find("time").attr("datetime");

        if (!title || !link) continue;

        jobs.push({
          source: "LinkedIn",
          title,
          company,
          location,
          link,
          salary: salary || null,
          postedDate: time || null
        });
      }
    } else {
      // Fetch full job details in parallel batches
      const BATCH_SIZE = 5;
      
      for (let i = 0; i < jobElements.length; i += BATCH_SIZE) {
        const batch = jobElements.slice(i, i + BATCH_SIZE);
        
        const batchPromises = batch.map(async (el) => {
          const title = $(el).find(".base-search-card__title").text().trim();
          const company = $(el).find(".base-search-card__subtitle").text().trim();
          const location = $(el).find(".job-search-card__location").text().trim();
          const link = $(el).find("a.base-card__full-link").attr("href");
          const salary = $(el).find(".job-search-card__salary-info").text().trim();
          const time = $(el).find("time").attr("datetime");

          if (!title || !link) return null;

          const job = {
            source: "LinkedIn",
            title,
            company,
            location,
            link,
            salary: salary || null,
            postedDate: time || null
          };

          // Fetch the full job page
          const details = await fetchJobDetails(link);
          Object.assign(job, details);
          
          return job;
        });

        const batchResults = await Promise.all(batchPromises);
        jobs.push(...batchResults.filter(job => job !== null));
        
        // Delay between batches
        if (i + BATCH_SIZE < jobElements.length) {
          await delay(500);
        }
      }
    }

    return {
      page,
      limit,
      totalResults: jobs.length,
      query,
      jobs
    };

  } catch (error) {
    console.error("Error scraping LinkedIn:", error.message);
    throw error;
  }
};

async function fetchJobDetails(jobUrl) {
  try {
    const { data } = await axios.get(jobUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
      },
      timeout: 10000
    });

    const $ = cheerio.load(data);

    // Extract full job description (the "About the job" section)
    const description = $(".show-more-less-html__markup").text().trim() || 
                       $(".description__text").text().trim() ||
                       $(".core-section-container__content").text().trim() ||
                       null;

    // Extract job criteria
    const jobType = extractCriteria($, "Employment type");
    const seniorityLevel = extractCriteria($, "Seniority level");
    const industries = extractCriteria($, "Industries");
    const jobFunction = extractCriteria($, "Job function");
    
    // Determine workplace type
    const workplaceType = determineWorkplaceType(description, $);

    // Extract applicant count
    const applicants = $(".num-applicants__caption").text().trim() || 
                      $(".applicant-count").text().trim() ||
                      null;

    // Extract company info
    const companyUrl = $(".topcard__org-name-link").attr("href") || null;
    const companySize = $(".topcard__flavor--metadata").text().trim() || null;

    // Extract skills if available
    const skills = [];
    $(".job-details-skill-match-status-list__skill").each((_, el) => {
      const skill = $(el).text().trim();
      if (skill) skills.push(skill);
    });

    return {
      description,
      jobType,
      seniorityLevel,
      industries,
      jobFunction,
      workplaceType,
      applicants,
      companyUrl,
      companySize,
      skills: skills.length > 0 ? skills : null,
      detailsFetched: true
    };

  } catch (error) {
    console.error(`Error fetching job details from ${jobUrl}:`, error.message);
    return {
      description: null,
      jobType: null,
      seniorityLevel: null,
      industries: null,
      jobFunction: null,
      workplaceType: null,
      applicants: null,
      companyUrl: null,
      companySize: null,
      skills: null,
      detailsFetched: false,
      error: error.message
    };
  }
}

function extractCriteria($, criteriaName) {
  return $(".description__job-criteria-item")
    .filter((_, el) => $(el).find(".description__job-criteria-subheader").text().trim() === criteriaName)
    .find(".description__job-criteria-text")
    .text()
    .trim() || null;
}

function determineWorkplaceType(description, $) {
  const workplaceFromCriteria = extractCriteria($, "Workplace type");
  
  if (workplaceFromCriteria) {
    return workplaceFromCriteria;
  }

  if (!description) return null;

  const lowerDesc = description.toLowerCase();
  
  if (lowerDesc.includes("remote") || lowerDesc.includes("work from home") || lowerDesc.includes("wfh")) {
    if (lowerDesc.includes("hybrid")) return "Hybrid";
    return "Remote";
  }
  
  if (lowerDesc.includes("on-site") || lowerDesc.includes("onsite") || lowerDesc.includes("office")) {
    return "On-site";
  }
  
  if (lowerDesc.includes("hybrid")) return "Hybrid";

  return null;
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}