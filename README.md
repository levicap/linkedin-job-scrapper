# LinkedIn profile Scraper with Authentication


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

