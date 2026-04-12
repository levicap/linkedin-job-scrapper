const express = require("express");
const cors = require("cors");
const scrapeLinkedIn = require("./linkedin");
const { scrapeCompanyPeople, closeBrowser } = require("./scraper");

const app = express();
app.use(cors());
app.use(express.json()); // Parse JSON request bodies

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// Job queue storage (in-memory)
const jobs = new Map();

function generateJobId() {
  return `job_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('\n🛑 Shutting down gracefully...');
  await closeBrowser();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('\n🛑 Shutting down gracefully...');
  await closeBrowser();
  process.exit(0);
});

// Fast endpoint - async job queue
app.get("/jobs/fast", async (req, res) => {
  const queries = req.query.queries 
    ? req.query.queries.split(',') 
    : ["full stack", "automation", "frontend", "backend"];
  const maxPages = parseInt(req.query.pages) || 10;
  const limit = parseInt(req.query.limit) || null; // Max total jobs to scrape
  const location = req.query.location || '';
  const jobType = req.query.jobType || null;
  const isRemote = req.query.isRemote === 'true' ? true : null;
  const hoursOld = req.query.hoursOld ? parseInt(req.query.hoursOld) : null;
  const fetchDetails = req.query.details === 'true';
  const fetchContacts = req.query.contacts === 'true';
  const contactsLimit = parseInt(req.query.contactsLimit) || 20;

  // Create job immediately
  const jobId = generateJobId();
  jobs.set(jobId, {
    id: jobId,
    status: 'pending',
    progress: { current: 0, total: null },
    params: { queries, maxPages, limit, location, jobType, isRemote, hoursOld, fetchDetails, fetchContacts, contactsLimit },
    createdAt: new Date().toISOString(),
    jobs: [],
    error: null
  });

  // Return job ID immediately
  res.json({
    jobId,
    status: 'pending',
    message: 'Job created. Use /jobs/status/:jobId to check progress and /jobs/result/:jobId to get results.',
    statusUrl: `/jobs/status/${jobId}`,
    resultUrl: `/jobs/result/${jobId}`
  });

  // Start processing in background
  processJobAsync(jobId, queries, maxPages, limit, {
    fetchDetails,
    fetchContacts,
    contactsLimit,
    location,
    jobType,
    isRemote,
    hoursOld
  });
});

// Background job processor
async function processJobAsync(jobId, queries, maxPages, limit, options) {
  const job = jobs.get(jobId);
  if (!job) return;

  try {
    job.status = 'processing';
    job.startedAt = new Date().toISOString();
    
    const allJobs = [];
    let totalScraped = 0;

    for (const query of queries) {
      if (limit && totalScraped >= limit) break;
      
      console.log(`[${jobId}] Searching: ${query}${options.location ? ` in ${options.location}` : ''}`);
      
      for (let page = 1; page <= maxPages; page++) {
        if (limit && totalScraped >= limit) break;
        
        const results = await scrapeLinkedIn(query, {
          page,
          ...options
        });
        
        // Apply limit if specified
        const jobsToAdd = limit ? results.jobs.slice(0, limit - totalScraped) : results.jobs;
        allJobs.push(...jobsToAdd);
        totalScraped += jobsToAdd.length;
        
        job.progress = { 
          current: totalScraped, 
          query,
          page,
          total: limit || `page ${page}/${maxPages}`
        };
        
        console.log(`[${jobId}] Page ${page}: ${jobsToAdd.length} jobs (total: ${totalScraped})`);
        
        if (limit && totalScraped >= limit) break;
        
        await delay(options.fetchDetails ? 2000 : 1000);
      }
    }

    const uniqueJobs = Array.from(
      new Map(allJobs.map(j => [j.link, j])).values()
    );

    job.status = 'completed';
    job.jobs = uniqueJobs;
    job.completedAt = new Date().toISOString();
    job.progress = { current: uniqueJobs.length, total: uniqueJobs.length };
    
    console.log(`[${jobId}] ✅ Completed: ${uniqueJobs.length} unique jobs`);

  } catch (err) {
    console.error(`[${jobId}] ❌ Error:`, err);
    job.status = 'failed';
    job.error = err.message;
    job.completedAt = new Date().toISOString();
  }
}

// Check job status
app.get("/jobs/status/:jobId", (req, res) => {
  const { jobId } = req.params;
  const job = jobs.get(jobId);

  if (!job) {
    return res.status(404).json({ error: 'Job not found' });
  }

  res.json({
    jobId: job.id,
    status: job.status,
    progress: job.progress,
    createdAt: job.createdAt,
    startedAt: job.startedAt,
    completedAt: job.completedAt,
    error: job.error,
    jobCount: job.jobs.length
  });
});

// Get job results
app.get("/jobs/result/:jobId", (req, res) => {
  const { jobId } = req.params;
  const job = jobs.get(jobId);

  if (!job) {
    return res.status(404).json({ error: 'Job not found' });
  }

  if (job.status === 'pending' || job.status === 'processing') {
    return res.json({
      jobId: job.id,
      status: job.status,
      progress: job.progress,
      message: 'Job is still processing. Check /jobs/status/:jobId for progress.'
    });
  }

  if (job.status === 'failed') {
    return res.status(500).json({
      jobId: job.id,
      status: job.status,
      error: job.error
    });
  }

  res.json({
    jobId: job.id,
    status: job.status,
    total: job.jobs.length,
    jobs: job.jobs,
    createdAt: job.createdAt,
    completedAt: job.completedAt
  });
});

// List all jobs
app.get("/jobs/list", (req, res) => {
  const allJobs = Array.from(jobs.values()).map(job => ({
    jobId: job.id,
    status: job.status,
    progress: job.progress,
    params: job.params,
    createdAt: job.createdAt,
    completedAt: job.completedAt,
    jobCount: job.jobs.length
  }));

  res.json({ total: allJobs.length, jobs: allJobs });
});

// Detailed endpoint - with job details (slower)
app.get("/jobs/detailed", async (req, res) => {
  const query = req.query.query || "developer";
  const maxPages = parseInt(req.query.pages) || 5;
  const limit = parseInt(req.query.limit) || 25; // Jobs per page
  const location = req.query.location || '';
  const jobType = req.query.jobType || null;
  const isRemote = req.query.isRemote === 'true' ? true : null;
  const hoursOld = req.query.hoursOld ? parseInt(req.query.hoursOld) : null;
  const fetchContacts = req.query.contacts === 'true'; // Allow enabling contacts
  const contactsLimit = parseInt(req.query.contactsLimit) || 20;

  try {
    const allJobs = [];

    for (let page = 1; page <= maxPages; page++) {
      const results = await scrapeLinkedIn(query, {
        page,
        limit,
        fetchDetails: true, // Fetch details including description
        fetchContacts,
        contactsLimit,
        location,
        jobType,
        isRemote,
        hoursOld
      });
      
      allJobs.push(...results.jobs);
      console.log(`Page ${page}: ${results.jobs.length} jobs`);
      
      await delay(2000);
    }

    res.json({
      total: allJobs.length,
      jobs: allJobs
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// Company people endpoint
app.get("/company/people", async (req, res) => {
  const companyUrl = req.query.company;
  const maxPages = parseInt(req.query.pages) || 1;
  const limit = parseInt(req.query.limit) || 50;

  if (!companyUrl) {
    return res.status(400).json({ 
      error: "Missing 'company' parameter. Provide company slug or URL.",
      example: "/company/people?company=notion or /company/people?company=https://www.linkedin.com/company/notion"
    });
  }

  try {
    const result = await scrapeCompanyPeople(companyUrl, { maxPages, limit });
    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// POST /company - Scrape company contacts endpoint
app.post("/company", async (req, res) => {
  const { companyUrl, maxPages, limit } = req.body;

  if (!companyUrl) {
    return res.status(400).json({ 
      error: "Missing 'companyUrl' in request body.",
      example: {
        companyUrl: "https://www.linkedin.com/company/notion",
        maxPages: 1,
        limit: 50
      }
    });
  }

  try {
    console.log(`📥 POST /company: Scraping ${companyUrl}`);
    const result = await scrapeCompanyPeople(companyUrl, {
      maxPages: maxPages || 1,
      limit: limit || 50
    });
    
    res.json({
      success: true,
      ...result
    });
  } catch (err) {
    console.error(`❌ Error scraping company: ${err.message}`);
    res.status(500).json({ 
      success: false,
      error: err.message 
    });
  }
});

// Debug endpoint - test fetching a single job
app.get("/debug/job", async (req, res) => {
  const jobUrl = req.query.url;
  
  if (!jobUrl) {
    return res.status(400).json({ 
      error: "Missing 'url' parameter",
      example: "/debug/job?url=https://www.linkedin.com/jobs/view/..."
    });
  }

  try {
    const axios = require('axios');
    const { headers } = require('./scraper');
    
    const { data } = await axios.get(jobUrl, { headers, timeout: 15000 });
    
    // Save HTML to file for inspection
    const fs = require('fs');
    const debugFile = 'debug-job-page.html';
    fs.writeFileSync(debugFile, data);
    
    const hasAuthwall = data.includes('authwall') || data.includes('Sign in to view') || data.includes('Join now');
    const hasDescription = data.includes('About the job') || data.includes('description');
    
    res.json({
      success: true,
      url: jobUrl,
      htmlLength: data.length,
      hasAuthwall,
      hasDescription,
      savedTo: debugFile,
      preview: data.substring(0, 1000)
    });
    
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.listen(3000, () => {
  console.log("Job API running on http://localhost:3000");
  console.log("\n🚀 Async Job Search (RECOMMENDED):");
  console.log("  Start:    /jobs/fast?queries=software engineer&limit=2&location=San Francisco, CA&contacts=true");
  console.log("  Status:   /jobs/status/:jobId");
  console.log("  Result:   /jobs/result/:jobId");
  console.log("  List All: /jobs/list");
  console.log("\n📋 Other Endpoints:");
  console.log("  Detailed: /jobs/detailed?query=developer&pages=1&location=New York, NY&limit=5&contacts=true");
  console.log("  People:   /company/people?company=notion");
  console.log("  Company:  POST /company (with JSON body: { companyUrl, maxPages, limit })");
  console.log("  Debug:    /debug/job?url=https://www.linkedin.com/jobs/view/...");
  console.log("\n⚙️  Parameters:");
  console.log("  &queries=software engineer,frontend  (comma-separated)");
  console.log("  &limit=2  (max total jobs to scrape)");
  console.log("  &pages=2  (max pages per query, default 10)");
  console.log("  &location=San Francisco, CA");
  console.log("  &jobType=fulltime|parttime|internship|contract");
  console.log("  &isRemote=true");
  console.log("  &hoursOld=72  (jobs posted in last 72 hours)");
  console.log("  &details=true  (fetch job descriptions)");
  console.log("  &contacts=true  (fetch company employees)");
  console.log("  &contactsLimit=20  (max contacts per job, default 20)");
  console.log("\n⚠️  NOTE:");
  console.log("  • /jobs/fast returns immediately with a jobId");
  console.log("  • Scraping happens in background");
  console.log("  • Use /jobs/status/:jobId to check progress");
  console.log("  • Use /jobs/result/:jobId to get results when done\n");
});