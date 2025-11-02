const XLSX = require('xlsx');
const { Pool } = require('pg');
const dotenv = require('dotenv');
const path = require('path');

// Load environment variables
dotenv.config();

// PostgreSQL connection
const pool = new Pool({
  host: process.env.PGHOST,
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  database: process.env.PGDATABASE,
  port: process.env.PGPORT,
});

// Helper function to generate embeddings
async function generateEmbedding(text) {
  try {
    // Use simple text processing fallback due to API limitations
    const cleanText = text.toLowerCase().replace(/[^\w\s]/g, ' ');
    const words = cleanText.split(/\s+/).filter(word => word.length > 2);
    const uniqueWords = [...new Set(words)];
    return JSON.stringify(uniqueWords.slice(0, 50));
  } catch (error) {
    console.error('Error generating embedding:', error);
    return JSON.stringify([]);
  }
}

// Initialize database tables
async function initDatabase() {
  try {
    console.log('Initializing database tables...');
    
    await pool.query(`
      CREATE TABLE IF NOT EXISTS incidents (
        id SERIAL PRIMARY KEY,
        incident_id VARCHAR(100) UNIQUE,
        title VARCHAR(500),
        description TEXT,
        category VARCHAR(100),
        priority VARCHAR(50),
        status VARCHAR(50),
        assigned_to VARCHAR(100),
        reporter VARCHAR(100),
        created_date TIMESTAMP,
        updated_date TIMESTAMP,
        resolution TEXT,
        embedding_data TEXT
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS incident_embeddings (
        id SERIAL PRIMARY KEY,
        incident_id VARCHAR(100),
        content_type VARCHAR(50),
        content TEXT,
        embedding_data TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    console.log('✅ Database tables initialized successfully');
  } catch (error) {
    console.error('❌ Database initialization error:', error);
    throw error;
  }
}

// Process Excel file and ingest data
async function ingestExcelFile(filePath) {
  try {
    console.log(`📄 Processing Excel file: ${filePath}`);
    
    // Read Excel file
    const workbook = XLSX.readFile(filePath);
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    const jsonData = XLSX.utils.sheet_to_json(worksheet);

    console.log(`📊 Found ${jsonData.length} rows in Excel file`);

    let processedCount = 0;
    let errors = [];

    for (let i = 0; i < jsonData.length; i++) {
      const row = jsonData[i];
      
      try {
        console.log(`Processing row ${i + 1}/${jsonData.length}...`);
        
        // Map Excel columns to database fields
        const incident = {
          incident_id: row['Incident ID'] || row['incident_id'] || row['ID'] || `INC-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
          title: row['Title'] || row['title'] || row['Subject'] || '',
          description: row['Description'] || row['description'] || row['Details'] || '',
          category: row['Category'] || row['category'] || row['Type'] || 'General',
          priority: row['Priority'] || row['priority'] || 'Medium',
          status: row['Status'] || row['status'] || 'Open',
          assigned_to: row['Assigned To'] || row['assigned_to'] || row['Assignee'] || '',
          reporter: row['Reporter'] || row['reporter'] || row['Created By'] || '',
          created_date: parseDate(row['Created Date'] || row['created_date'] || row['Date']) || new Date(),
          updated_date: parseDate(row['Updated Date'] || row['updated_date'] || row['Modified']) || new Date(),
          resolution: row['Resolution'] || row['resolution'] || row['Solution'] || ''
        };

        // Validate required fields
        if (!incident.title && !incident.description) {
          throw new Error('Title or description is required');
        }

        // Generate embedding for searchable content
        const searchableContent = `${incident.title} ${incident.description} ${incident.category} ${incident.resolution}`.trim();
        const embedding = await generateEmbedding(searchableContent);
        const embeddingValue = Array.isArray(embedding) ? JSON.stringify(embedding) : embedding;

        // Insert into database
        await pool.query(`
          INSERT INTO incidents (
            incident_id, title, description, category, priority, status,
            assigned_to, reporter, created_date, updated_date, resolution, embedding_data
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
          ON CONFLICT (incident_id) DO UPDATE SET
            title = EXCLUDED.title,
            description = EXCLUDED.description,
            category = EXCLUDED.category,
            priority = EXCLUDED.priority,
            status = EXCLUDED.status,
            assigned_to = EXCLUDED.assigned_to,
            reporter = EXCLUDED.reporter,
            updated_date = EXCLUDED.updated_date,
            resolution = EXCLUDED.resolution,
            embedding_data = EXCLUDED.embedding_data
        `, [
          incident.incident_id, incident.title, incident.description,
          incident.category, incident.priority, incident.status,
          incident.assigned_to, incident.reporter, incident.created_date,
          incident.updated_date, incident.resolution, embeddingValue
        ]);

        // Store embedding separately for advanced search
        await pool.query(`
          INSERT INTO incident_embeddings (incident_id, content_type, content, embedding_data)
          VALUES ($1, $2, $3, $4)
          ON CONFLICT DO NOTHING
        `, [incident.incident_id, 'full_text', searchableContent, embeddingValue]);

        processedCount++;
        
      } catch (rowError) {
        const errorMsg = `Row ${i + 1}: ${rowError.message}`;
        errors.push(errorMsg);
        console.error(`❌ ${errorMsg}`);
      }
    }

    console.log(`\n✅ Processing complete:`);
    console.log(`   📊 Total rows: ${jsonData.length}`);
    console.log(`   ✅ Successfully processed: ${processedCount}`);
    console.log(`   ❌ Errors: ${errors.length}`);

    if (errors.length > 0) {
      console.log(`\n⚠️  Error details:`);
      errors.forEach(error => console.log(`   ${error}`));
    }

    return {
      success: true,
      totalRows: jsonData.length,
      processedCount,
      errors
    };

  } catch (error) {
    console.error('❌ Excel processing error:', error);
    throw error;
  }
}

// Helper function to parse dates
function parseDate(dateString) {
  if (!dateString) return null;
  
  const date = new Date(dateString);
  if (isNaN(date.getTime())) {
    // Try different date formats
    const formats = [
      /(\d{1,2})\/(\d{1,2})\/(\d{4})/, // MM/DD/YYYY
      /(\d{4})-(\d{1,2})-(\d{1,2})/, // YYYY-MM-DD
      /(\d{1,2})-(\d{1,2})-(\d{4})/, // DD-MM-YYYY
    ];
    
    for (const format of formats) {
      const match = dateString.match(format);
      if (match) {
        const [, first, second, third] = match;
        const parsedDate = new Date(third, second - 1, first);
        if (!isNaN(parsedDate.getTime())) {
          return parsedDate;
        }
      }
    }
    return new Date(); // Fallback to current date
  }
  
  return date;
}

// Get database statistics
async function getStats() {
  try {
    const stats = await pool.query(`
      SELECT 
        COUNT(*) as total_incidents,
        COUNT(CASE WHEN status = 'Open' THEN 1 END) as open_incidents,
        COUNT(CASE WHEN status = 'Closed' THEN 1 END) as closed_incidents,
        COUNT(CASE WHEN priority = 'High' THEN 1 END) as high_priority,
        COUNT(CASE WHEN priority = 'Medium' THEN 1 END) as medium_priority,
        COUNT(CASE WHEN priority = 'Low' THEN 1 END) as low_priority
      FROM incidents
    `);

    const categories = await pool.query(`
      SELECT category, COUNT(*) as count 
      FROM incidents 
      WHERE category IS NOT NULL AND category != ''
      GROUP BY category 
      ORDER BY count DESC
    `);

    console.log('\n📊 Database Statistics:');
    console.log(`   Total Incidents: ${stats.rows[0].total_incidents}`);
    console.log(`   Open: ${stats.rows[0].open_incidents}`);
    console.log(`   Closed: ${stats.rows[0].closed_incidents}`);
    console.log(`   High Priority: ${stats.rows[0].high_priority}`);
    console.log(`   Medium Priority: ${stats.rows[0].medium_priority}`);
    console.log(`   Low Priority: ${stats.rows[0].low_priority}`);

    if (categories.rows.length > 0) {
      console.log('\n📋 Categories:');
      categories.rows.forEach(cat => {
        console.log(`   ${cat.category}: ${cat.count}`);
      });
    }

    return { summary: stats.rows[0], categories: categories.rows };
  } catch (error) {
    console.error('Error fetching stats:', error);
    return null;
  }
}

// Main execution
async function main() {
  try {
    const args = process.argv.slice(2);
    
    if (args.length === 0) {
      console.log(`
🚀 Incident Management Excel Ingestion Tool

Usage:
  node tools/ingest-excel.js <excel-file-path>
  node tools/ingest-excel.js --stats
  node tools/ingest-excel.js --init

Examples:
  node tools/ingest-excel.js ./data/incidents.xlsx
  node tools/ingest-excel.js --stats
  node tools/ingest-excel.js --init

Options:
  --stats    Show database statistics
  --init     Initialize database tables only
      `);
      process.exit(0);
    }

    // Initialize database
    await initDatabase();

    if (args[0] === '--stats') {
      await getStats();
    } else if (args[0] === '--init') {
      console.log('✅ Database initialization complete');
    } else {
      const filePath = path.resolve(args[0]);
      
      // Check if file exists
      const fs = require('fs');
      if (!fs.existsSync(filePath)) {
        throw new Error(`File not found: ${filePath}`);
      }

      // Process the file
      const result = await ingestExcelFile(filePath);
      
      // Show stats after processing
      await getStats();
    }

  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

// Run if called directly
if (require.main === module) {
  main();
}

module.exports = {
  ingestExcelFile,
  generateEmbedding,
  initDatabase,
  getStats
};