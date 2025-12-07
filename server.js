const express = require("express");
const cors = require("cors");
const scrapeLinkedIn = require("./linkedin");

const app = express();
app.use(cors());

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// Fast endpoint - no details
app.get("/jobs/fast", async (req, res) => {
  const queries = req.query.queries 
    ? req.query.queries.split(',') 
    : ["full stack", "automation", "frontend", "backend"];
  const maxPages = parseInt(req.query.pages) || 10;

  try {
    const allJobs = [];

    for (const query of queries) {
      console.log(`Searching: ${query}`);
      
      for (let page = 1; page <= maxPages; page++) {
        const results = await scrapeLinkedIn(query, {
          page,
          fetchDetails: false // Fast mode
        });
        
        allJobs.push(...results.jobs);
        console.log(`  Page ${page}: ${results.jobs.length} jobs`);
        
        await delay(1000); // Minimal delay
      }
    }

    const uniqueJobs = Array.from(
      new Map(allJobs.map(job => [job.link, job])).values()
    );

    res.json({
      total: uniqueJobs.length,
      jobs: uniqueJobs
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// Detailed endpoint - with job details (slower)
app.get("/jobs/detailed", async (req, res) => {
  const query = req.query.query || "developer";
  const maxPages = parseInt(req.query.pages) || 5;

  try {
    const allJobs = [];

    for (let page = 1; page <= maxPages; page++) {
      const results = await scrapeLinkedIn(query, {
        page,
        fetchDetails: true // Fetch details in batches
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

app.listen(3000, () => {
  console.log("Job API running on http://localhost:3000");
  console.log("\nEndpoints:");
  console.log("  Fast:     /jobs/fast?queries=fullstack,automation&pages=10");
  console.log("  Detailed: /jobs/detailed?query=developer&pages=5");
});