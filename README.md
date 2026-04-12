# LinkedIn Job Scraper with Authentication

Scrape LinkedIn jobs with full details, descriptions, salary info, and company employee contacts.

## 🚀 Quick Start

### 1. Install Dependencies
```bash
npm install
```

### 2. Login to LinkedIn (Required for company contacts)
```bash
npm run login
```
Or:
```bash
node login.js
```

This will:
- Open a browser window
- Navigate to LinkedIn login page
- Wait for you to login manually
- Capture and save your cookies to `linkedin-cookies.json`
- Test the cookies to ensure they work

**Important:** Keep your cookies file private! It's already added to `.gitignore`.

### 3. Start the Server
```bash
npm start
```
Or:
```bash
node server.js
```

## 📋 API Endpoints

### Job Search Endpoints

#### Fast Mode (Basic Info Only)
```
GET /jobs/fast?queries=software engineer&pages=2&location=San Francisco, CA
```

#### Detailed Mode (With Descriptions)
```
GET /jobs/detailed?query=developer&pages=1&location=New York, NY&contacts=true
```

#### With Company Contacts
```
GET /jobs/detailed?query=engineer&pages=1&contacts=true&contactsLimit=20
```

### Company People Endpoint
```
GET /company/people?company=notion&limit=50
```

## 🔧 Query Parameters

### Job Search Parameters:
- `query` or `queries` - Search term(s). Multiple queries separated by comma
- `pages` - Number of pages to scrape (default: 5)
- `location` - Location filter (e.g., "San Francisco, CA", "United States")
- `jobType` - Filter by type: `fulltime`, `parttime`, `internship`, `contract`
- `isRemote` - Set to `true` for remote jobs only
- `hoursOld` - Filter jobs posted in last X hours (e.g., 48, 72)
- `details` - Set to `true` on `/jobs/fast` to fetch descriptions
- `contacts` - Set to `true` to scrape company employees (requires cookies)
- `contactsLimit` - Max contacts per company (default: 20)

### Company People Parameters:
- `company` - Company slug or full URL (e.g., "notion" or "https://www.linkedin.com/company/notion")
- `limit` - Max number of people to return (default: 50)

## 📊 Example Response

```json
{
  "total": 25,
  "jobs": [
    {
      "source": "LinkedIn",
      "title": "Software Engineer",
      "company": "Acme Corp",
      "location": "San Francisco, CA",
      "link": "https://www.linkedin.com/jobs/view/...",
      "salary": "$120,000 - $180,000/yr",
      "description": "Full job description...",
      "seniorityLevel": "Mid-Senior level",
      "industries": "Software Development",
      "jobType": "Full-time",
      "applicants": "Be among the first 25 applicants",
      "poster": {
        "name": "John Doe",
        "title": "Senior Engineering Manager",
        "profileUrl": "https://linkedin.com/in/johndoe"
      },
      "contacts": [
        {
          "name": "Jane Smith",
          "title": "Software Engineer",
          "profileUrl": "https://linkedin.com/in/janesmith",
          "location": "San Francisco Bay Area"
        }
      ]
    }
  ]
}
```

## 🔐 Authentication & Cookies

Company employee scraping requires authentication. Here's the workflow:

1. **Login Once**: Run `npm run login` to capture your cookies
2. **Cookies Auto-Load**: The scraper automatically loads cookies on startup
3. **Cookie Expiry**: LinkedIn cookies typically last 30+ days
4. **Re-login**: If cookies expire, run `npm run login` again

**Security Notes:**
- Cookies file is in `.gitignore` - never commit it
- Cookies give full access to your LinkedIn account
- Don't share your cookies file with anyone

## 🎯 Usage Examples

### Get Remote Jobs Posted in Last 48 Hours
```
http://localhost:3000/jobs/detailed?query=software engineer&location=United States&isRemote=true&hoursOld=48&pages=2
```

### Get Jobs with Company Contacts
```
http://localhost:3000/jobs/detailed?query=python developer&location=San Francisco, CA&contacts=true&contactsLimit=30&pages=1
```

### Get Employees from a Company
```
http://localhost:3000/company/people?company=speechifyinc&limit=50
```

### Multiple Search Terms, Fast Mode
```
http://localhost:3000/jobs/fast?queries=full stack,backend,frontend&pages=5&location=New York, NY
```

## ⚠️ Rate Limiting

LinkedIn actively rate limits scrapers:
- **Without cookies**: Very limited, blocked quickly
- **With cookies**: Better, but still rate limited
- **Recommendations**:
  - Use delays between requests (built-in)
  - Limit pages to 1-3 per search
  - Use proxies for large-scale scraping
  - Consider LinkedIn API for production

## 🛠️ Troubleshooting

### Cookies Not Working
- Run `npm run login` again
- Make sure you completed the full login (including 2FA)
- Wait until you see your feed before the script captures cookies

### Empty Contacts Array
- Ensure you've run `npm run login` first
- Cookies may have expired - re-login
- Some companies may restrict people page access

### Rate Limited
- Reduce `pages` parameter
- Increase delays between requests
- Use fewer simultaneous searches
- Consider using proxies

## 📦 Dependencies

- `express` - Web server
- `ts-jobspy` - Job scraping library
- `axios` - HTTP requests
- `cheerio` - HTML parsing
- `puppeteer` - Browser automation for login
- `cors` - CORS middleware

## 📝 License

MIT
