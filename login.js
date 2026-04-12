const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');

const COOKIES_FILE = path.join(__dirname, 'linkedin-cookies.json');

async function loginToLinkedIn() {
  console.log('🚀 Starting LinkedIn login process...\n');
  
  const browser = await puppeteer.launch({
    headless: false, // Show browser so user can login
    defaultViewport: null,
    args: [
      '--start-maximized',
      '--no-sandbox',
      '--disable-setuid-sandbox'
    ]
  });

  try {
    const page = await browser.newPage();
    
    // Navigate to LinkedIn login page
    console.log('📱 Opening LinkedIn login page...');
    await page.goto('https://www.linkedin.com/login', {
      waitUntil: 'networkidle2',
      timeout: 60000
    });

    console.log('\n✋ PLEASE LOGIN MANUALLY IN THE BROWSER WINDOW');
    console.log('   1. Enter your LinkedIn email and password');
    console.log('   2. Complete any 2FA/verification if required');
    console.log('   3. Wait until you see your LinkedIn feed\n');
    console.log('⏳ Waiting for you to complete login...\n');

    // Wait for user to login - check for feed page
    await page.waitForFunction(
      () => {
        return window.location.href.includes('/feed') || 
               window.location.href === 'https://www.linkedin.com/' ||
               document.querySelector('.global-nav') !== null;
      },
      { timeout: 300000 } // 5 minutes timeout for user to login
    );

    console.log('✅ Login detected! Capturing cookies...\n');

    // Wait a bit to ensure all cookies are set
    await new Promise(resolve => setTimeout(resolve, 3000));

    // Get all cookies
    const cookies = await page.cookies();
    
    // Save cookies to file
    fs.writeFileSync(COOKIES_FILE, JSON.stringify(cookies, null, 2));
    
    console.log(`💾 Cookies saved to: ${COOKIES_FILE}`);
    console.log(`📊 Total cookies captured: ${cookies.length}\n`);

    // Test the cookies by visiting a protected page
    console.log('🧪 Testing cookies by visiting company people page...');
    await page.goto('https://www.linkedin.com/company/microsoft/people/', {
      waitUntil: 'networkidle2',
      timeout: 30000
    });

    await new Promise(resolve => setTimeout(resolve, 2000));

    // Check if we can see people
    const peopleVisible = await page.evaluate(() => {
      return document.body.innerText.includes('employees') || 
             document.querySelector('.org-people-profile-card') !== null ||
             document.querySelector('.artdeco-entity-lockup') !== null;
    });

    if (peopleVisible) {
      console.log('✅ Cookies are working! You can now scrape authenticated pages.\n');
    } else {
      console.log('⚠️  Cookies saved, but test page may require additional verification.\n');
    }

    console.log('🎉 Setup complete! You can now close the browser.');
    console.log('   Run your scraper with the saved cookies.\n');

    // Keep browser open for a bit so user can verify
    await new Promise(resolve => setTimeout(resolve, 5000));

  } catch (error) {
    console.error('\n❌ Error during login process:', error.message);
    
    if (error.message.includes('timeout')) {
      console.log('\n⏰ Timeout - Please try again and complete login faster.');
    }
  } finally {
    await browser.close();
    console.log('\n👋 Browser closed. Cookies are saved and ready to use!\n');
  }
}

// Check if cookies already exist
function checkExistingCookies() {
  if (fs.existsSync(COOKIES_FILE)) {
    console.log('⚠️  Found existing LinkedIn cookies.\n');
    const stats = fs.statSync(COOKIES_FILE);
    const age = (Date.now() - stats.mtime.getTime()) / (1000 * 60 * 60 * 24);
    console.log(`📅 Cookies age: ${age.toFixed(1)} days old`);
    
    if (age > 30) {
      console.log('⚠️  Cookies are old and may have expired.\n');
    } else {
      console.log('✅ Cookies are relatively fresh.\n');
    }
    
    console.log('Do you want to login again and overwrite? (Ctrl+C to cancel)\n');
  }
}

// Main execution
console.log('═══════════════════════════════════════════════════');
console.log('   LinkedIn Cookie Capture Script');
console.log('═══════════════════════════════════════════════════\n');

checkExistingCookies();

setTimeout(() => {
  loginToLinkedIn().catch(err => {
    console.error('Failed:', err);
    process.exit(1);
  });
}, 2000);
