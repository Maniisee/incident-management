const express = require('express');
const bodyParser = require('body-parser');
const multer = require('multer');
const xlsx = require('xlsx');
const fs = require('fs');
const path = require('path');
const fetch = require('cross-fetch');
const { Pool } = require('pg');
const session = require('express-session');
const { 
  sessionConfig, 
  requireAuth, 
  requireRole, 
  handleLogin, 
  handleLogout, 
  getCurrentUser, 
  hasPermission 
} = require('./auth');
require('dotenv').config();

const app = express();
app.use(bodyParser.json());
app.use(express.static('public'));
app.use(express.static('.')); // Serve HTML files from root directory

// Session middleware
app.use(session(sessionConfig));

// env validation (log missing but do not exit to aid debugging)
const requiredEnv = ['PGHOST','PGUSER','PGPASSWORD','PGDATABASE','PGPORT'];
const missing = requiredEnv.filter(k => !process.env[k]);
if (missing.length) console.error('Missing env vars:', missing.join(', '));

// ensure uploads directory exists and is a directory
const uploadsDir = path.join(__dirname, 'uploads');
if (fs.existsSync(uploadsDir)) {
  if (!fs.statSync(uploadsDir).isDirectory()) {
    const bak = uploadsDir + '.bak.' + Date.now();
    fs.renameSync(uploadsDir, bak);
    console.warn(`Renamed file ${uploadsDir} -> ${bak}`);
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
} else {
  fs.mkdirSync(uploadsDir, { recursive: true });
}
const upload = multer({ dest: uploadsDir });

// configure pg Pool using environment variables
const pool = new Pool({
  host: process.env.PGHOST || 'localhost',
  user: process.env.PGUSER || 'postgres',
  password: process.env.PGPASSWORD || '',
  database: process.env.PGDATABASE || 'incidents_db',
  port: parseInt(process.env.PGPORT) || 5432,
});

// quick DB connect check
pool.connect().then(async c => { 
  console.log('PG: connected to database:', pool.options.database);
  try {
    const result = await c.query("SELECT current_database(), current_user");
    console.log('Connected to DB:', result.rows[0].current_database, 'as user:', result.rows[0].current_user);
    const tables = await c.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'");
    console.log('Available tables:', tables.rows.map(r => r.table_name));
  } catch (err) {
    console.error('Debug query error:', err.message);
  }
  c.release(); 
}).catch(e => { console.error('PG connect error:', e.message); });

// OpenAI config
const OPENAI_KEY = process.env.OPENAI_API_KEY || null;
const EMBEDDING_MODEL = process.env.OPENAI_EMBED_MODEL || 'text-embedding-3-small';

// helper: call OpenAI embeddings
async function getEmbeddingOpenAI(text) {
  if (!OPENAI_KEY) throw new Error('OPENAI_API_KEY not set');
  const resp = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${OPENAI_KEY}` },
    body: JSON.stringify({ model: EMBEDDING_MODEL, input: text })
  });
  const j = await resp.json();
  if (j?.data?.[0]?.embedding) return j.data[0].embedding;
  throw new Error('No embedding returned');
}

// cosine similarity
function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) + 1e-12);
}

// ensure schema
async function ensureSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS incidents (
      id SERIAL PRIMARY KEY,
      incident_id VARCHAR(200) UNIQUE,
      application_name VARCHAR(200),
      priority VARCHAR(50),
      status VARCHAR(50),
      opened_time TIMESTAMP,
      resolved_time TIMESTAMP,
      assignee VARCHAR(200),
      summary TEXT,
      description TEXT,
      embedding JSONB
    );
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_incidents_text ON incidents USING gin (to_tsvector('english', coalesce(summary,'') || ' ' || coalesce(description,'')));`);
}
ensureSchema().catch(err => console.error('schema error', err.message));

// Upload Excel endpoint
app.post('/upload-excel', requireAuth, upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  try {
    const wb = xlsx.readFile(req.file.path);
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rows = xlsx.utils.sheet_to_json(sheet, { defval: null });

    for (const r of rows) {
      const incident_id = r.incident_id || r['Incident ID'] || r.id || null;
      const summary = (r.summary || r.Summary || '') || '';
      const description = (r.description || r.Description || '') || '';
      const combined = `${summary}\n${description}`.trim();
      let embedding = null;
      try {
        if (OPENAI_KEY && combined) embedding = await getEmbeddingOpenAI(combined);
      } catch (err) {
        console.error('embedding error', err.message);
      }

      await pool.query(
        `INSERT INTO incidents (incident_id, application_name, priority, status, opened_time, resolved_time, assignee, summary, description, embedding)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (incident_id) DO UPDATE SET
           application_name=EXCLUDED.application_name,
           priority=EXCLUDED.priority,
           status=EXCLUDED.status,
           opened_time=EXCLUDED.opened_time,
           resolved_time=EXCLUDED.resolved_time,
           assignee=EXCLUDED.assignee,
           summary=EXCLUDED.summary,
           description=EXCLUDED.description,
           embedding=EXCLUDED.embedding`,
        [
          incident_id,
          r.application_name || r.Application || null,
          r.priority || null,
          r.status || null,
          r.opened_time || r.Opened || null,
          r.resolved_time || r.Resolved || null,
          r.assignee || null,
          summary || null,
          description || null,
          embedding ? JSON.stringify(embedding) : null,
        ]
      );
    }

    fs.unlinkSync(req.file.path);
    res.json({ ok: true, rows: rows.length });
  } catch (err) {
    console.error('upload error', err);
    if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(500).json({ error: 'Upload failed' });
  }
});

// List incidents API
app.get('/api/incidents', requireAuth, async (req, res) => {
  try {
    const { status, category, priority, limit = 200 } = req.query;
    const clauses = [], params = [];
    if (status) { params.push(status); clauses.push(`status = $${params.length}`); }
    if (category) { params.push(category); clauses.push(`category = $${params.length}`); }
    if (priority) { params.push(priority); clauses.push(`priority = $${params.length}`); }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const sql = `SELECT id, incident_id, title, category, priority, status, created_date, assigned_to, reporter FROM incidents ${where} ORDER BY created_date DESC LIMIT $${params.length + 1}`;
    params.push(Number(limit));
    const { rows } = await pool.query(sql, params);
    res.json({ rows });
  } catch (err) {
    console.error('api error', err);
    res.status(500).json({ error: 'DB error' });
  }
});

// Stats API endpoint
app.get('/api/stats', requireAuth, async (req, res) => {
  try {
    // Get summary statistics
    const summaryQuery = `
      SELECT 
        COUNT(*) as total_incidents,
        COUNT(CASE WHEN LOWER(status) LIKE '%open%' THEN 1 END) as open_incidents,
        COUNT(CASE WHEN LOWER(status) LIKE '%closed%' OR LOWER(status) LIKE '%resolved%' THEN 1 END) as closed_incidents,
        COUNT(CASE WHEN LOWER(priority) LIKE '%high%' THEN 1 END) as high_priority
      FROM incidents
    `;
    
    const { rows: summaryRows } = await pool.query(summaryQuery);
    const summary = summaryRows[0] || {};
    
    // Get category breakdown
    const categoryQuery = `
      SELECT category, COUNT(*) as count 
      FROM incidents 
      WHERE category IS NOT NULL AND category != '' 
      GROUP BY category 
      ORDER BY count DESC 
      LIMIT 10
    `;
    
    const { rows: categoryRows } = await pool.query(categoryQuery);
    
    res.json({
      summary: {
        total_incidents: parseInt(summary.total_incidents) || 0,
        open_incidents: parseInt(summary.open_incidents) || 0,
        closed_incidents: parseInt(summary.closed_incidents) || 0,
        high_priority: parseInt(summary.high_priority) || 0
      },
      categories: categoryRows
    });
    
  } catch (err) {
    console.error('Stats API error:', err);
    res.status(500).json({ 
      error: 'Failed to load statistics',
      summary: { total_incidents: 0, open_incidents: 0, closed_incidents: 0, high_priority: 0 },
      categories: []
    });
  }
});

// API Chat endpoint
// API endpoint to get real-time stats
app.get('/api/stats', requireAuth, async (req, res) => {
  try {
    // Get basic counts
    const totalResult = await pool.query('SELECT COUNT(*) as count FROM incidents');
    const openResult = await pool.query('SELECT COUNT(*) as count FROM incidents WHERE status = $1', ['Open']);
    const closedResult = await pool.query('SELECT COUNT(*) as count FROM incidents WHERE status = $1', ['Closed']);
    const highPriorityResult = await pool.query('SELECT COUNT(*) as count FROM incidents WHERE priority = $1', ['High']);
    
    // Get recent activity
    const recentResult = await pool.query(`
      SELECT COUNT(*) as count 
      FROM incidents 
      WHERE created_date >= NOW() - INTERVAL '7 days'
    `);
    
    // Get category breakdown
    const categoryResult = await pool.query(`
      SELECT category, COUNT(*) as count 
      FROM incidents 
      GROUP BY category 
      ORDER BY count DESC 
      LIMIT 5
    `);
    
    // Get status breakdown
    const statusResult = await pool.query(`
      SELECT status, COUNT(*) as count 
      FROM incidents 
      GROUP BY status 
      ORDER BY count DESC
    `);
    
    res.json({
      success: true,
      summary: {
        total_incidents: parseInt(totalResult.rows[0].count),
        open_incidents: parseInt(openResult.rows[0].count),
        closed_incidents: parseInt(closedResult.rows[0].count),
        high_priority: parseInt(highPriorityResult.rows[0].count),
        recent_activity: parseInt(recentResult.rows[0].count)
      },
      categories: categoryResult.rows,
      statuses: statusResult.rows,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error fetching stats:', error);
    res.status(500).json({ 
      error: 'Failed to fetch statistics',
      details: error.message 
    });
  }
});

// API endpoint to get user info
app.get('/api/user', requireAuth, (req, res) => {
  res.json({
    success: true,
    user: {
      username: req.session.user.username,
      role: req.session.user.role,
      last_login: req.session.user.last_login
    }
  });
});

// Enhanced chat endpoint
app.post('/api/chat', requireAuth, async (req, res) => {
  const message = (req.body.message || '').trim();
  if (!message) return res.json({ response: 'Please ask a question about incidents.' });

  try {
    const messageLower = message.toLowerCase();
    let response = '';
    let incidents = [];

    // Handle statistical queries
    if (messageLower.includes('total') && (messageLower.includes('incident') || messageLower.includes('count'))) {
      // Check if it's a month-specific total query
      const monthMatch = messageLower.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/);
      const yearMatch = messageLower.match(/\b(20\d{2})\b/);
      
      if (monthMatch) {
        const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
        const monthNum = months.indexOf(monthMatch[0]) + 1;
        const year = yearMatch ? yearMatch[0] : new Date().getFullYear();
        
        const { rows } = await pool.query(
          `SELECT COUNT(*) as count FROM incidents 
           WHERE EXTRACT(MONTH FROM created_date) = $1 AND EXTRACT(YEAR FROM created_date) = $2`,
          [monthNum, year]
        );
        response = `Total incidents in ${monthMatch[0]} ${year}: ${rows[0].count}`;
      } else {
        const { rows } = await pool.query('SELECT COUNT(*) as total FROM incidents');
        response = `Total number of incidents: ${rows[0].total}`;
      }
      
    } else if (messageLower.includes('count') && messageLower.includes('month')) {
      // Extract month/year from query
      const monthMatch = messageLower.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december|\d{1,2})\b/);
      const yearMatch = messageLower.match(/\b(20\d{2})\b/);
      
      if (monthMatch) {
        const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
        let monthNum = months.indexOf(monthMatch[0]);
        if (monthNum === -1) monthNum = parseInt(monthMatch[0]) - 1;
        const year = yearMatch ? yearMatch[0] : new Date().getFullYear();
        
        const { rows } = await pool.query(
          `SELECT COUNT(*) as count FROM incidents 
           WHERE EXTRACT(MONTH FROM created_date) = $1 AND EXTRACT(YEAR FROM created_date) = $2`,
          [monthNum + 1, year]
        );
        response = `Number of incidents in ${monthMatch[0]} ${year}: ${rows[0].count}`;
      } else {
        response = "Please specify a month (e.g., 'January' or '01') to get incident count.";
      }
      
    } else if (messageLower.includes('incidents in') || (messageLower.includes('in') && (messageLower.includes('january') || messageLower.includes('february') || messageLower.includes('march') || messageLower.includes('april') || messageLower.includes('may') || messageLower.includes('june') || messageLower.includes('july') || messageLower.includes('august') || messageLower.includes('september') || messageLower.includes('october') || messageLower.includes('november') || messageLower.includes('december')))) {
      // Handle "incidents in [month]" queries
      const monthMatch = messageLower.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/);
      const yearMatch = messageLower.match(/\b(20\d{2})\b/);
      
      if (monthMatch) {
        const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
        const monthNum = months.indexOf(monthMatch[0]) + 1;
        const year = yearMatch ? yearMatch[0] : new Date().getFullYear();
        
        const { rows } = await pool.query(
          `SELECT COUNT(*) as count FROM incidents 
           WHERE EXTRACT(MONTH FROM created_date) = $1 AND EXTRACT(YEAR FROM created_date) = $2`,
          [monthNum, year]
        );
        response = `Number of incidents in ${monthMatch[0]} ${year}: ${rows[0].count}`;
      } else {
        response = "Please specify a valid month name.";
      }
      
    } else if (messageLower.includes('open') && messageLower.includes('incident')) {
      const { rows } = await pool.query(
        "SELECT COUNT(*) as count FROM incidents WHERE LOWER(status) LIKE '%open%' OR LOWER(status) LIKE '%new%'"
      );
      response = `Number of open incidents: ${rows[0].count}`;
      
    } else if (messageLower.includes('closed') && messageLower.includes('incident')) {
      const { rows } = await pool.query(
        "SELECT COUNT(*) as count FROM incidents WHERE LOWER(status) LIKE '%closed%' OR LOWER(status) LIKE '%resolved%'"
      );
      response = `Number of closed incidents: ${rows[0].count}`;
      
    } else if (messageLower.includes('high priority') || (messageLower.includes('priority') && messageLower.includes('high'))) {
      const { rows } = await pool.query(
        "SELECT COUNT(*) as count, incident_id, title, category FROM incidents WHERE LOWER(priority) LIKE '%high%' GROUP BY incident_id, title, category ORDER BY incident_id LIMIT 10"
      );
      if (rows.length > 0) {
        response = `Number of high priority incidents: ${rows.length}`;
        incidents = rows;
      } else {
        response = "No high priority incidents found.";
      }
      
    } else if (messageLower.includes('category') || messageLower.includes('application')) {
      const { rows } = await pool.query(
        `SELECT category, COUNT(*) as count 
         FROM incidents 
         WHERE category IS NOT NULL AND category != '' 
         GROUP BY category 
         ORDER BY count DESC`
      );
      if (rows.length > 0) {
        const categoryList = rows.map(r => `${r.category}: ${r.count}`).join(', ');
        response = `Incidents by category: ${categoryList}`;
      } else {
        response = "No categorized incidents found.";
      }
      
    } else if (messageLower.includes('assignee') || messageLower.includes('assigned')) {
      const { rows } = await pool.query(
        `SELECT assigned_to, COUNT(*) as count 
         FROM incidents 
         WHERE assigned_to IS NOT NULL AND assigned_to != '' 
         GROUP BY assigned_to 
         ORDER BY count DESC 
         LIMIT 10`
      );
      if (rows.length > 0) {
        const assigneeList = rows.map(r => `${r.assignee}: ${r.count}`).join(', ');
        response = `Incidents by assignee: ${assigneeList}`;
      } else {
        response = "No assigned incidents found.";
      }
      
    } else if (messageLower.includes('recent') || messageLower.includes('latest')) {
      const { rows } = await pool.query(
        `SELECT incident_id, summary as title, application_name as category, priority, status, 
                assignee as assigned_to, opened_time as created_date
         FROM incidents 
         ORDER BY opened_time DESC 
         LIMIT 5`
      );
      response = `Latest 5 incidents:`;
      incidents = rows;
      
    } else if (messageLower.includes('today')) {
      const { rows } = await pool.query(
        `SELECT COUNT(*) as count FROM incidents 
         WHERE DATE(created_date) = CURRENT_DATE`
      );
      response = `Incidents opened today: ${rows[0].count}`;
      
    } else if (messageLower.includes('this week') || messageLower.includes('recent')) {
      const { rows } = await pool.query(
        `SELECT COUNT(*) as count FROM incidents 
         WHERE created_date >= DATE_TRUNC('week', CURRENT_DATE)`
      );
      response = `Incidents opened this week: ${rows[0].count}`;
      
    } else if (messageLower.includes('this month')) {
      const { rows } = await pool.query(
        `SELECT COUNT(*) as count FROM incidents 
         WHERE EXTRACT(MONTH FROM created_date) = EXTRACT(MONTH FROM CURRENT_DATE) 
         AND EXTRACT(YEAR FROM created_date) = EXTRACT(YEAR FROM CURRENT_DATE)`
      );
      response = `Incidents opened this month: ${rows[0].count}`;
      
    } else if (messageLower.includes('average') && messageLower.includes('resolution')) {
      const { rows } = await pool.query(
        `SELECT AVG(EXTRACT(EPOCH FROM (updated_date - created_date))/3600) as avg_hours
         FROM incidents 
         WHERE updated_date IS NOT NULL AND created_date IS NOT NULL AND status LIKE '%closed%'`
      );
      const avgHours = rows[0].avg_hours ? Math.round(rows[0].avg_hours * 100) / 100 : 0;
      response = `Average resolution time: ${avgHours} hours (based on closed incidents)`;
      
    } else if ((messageLower.includes('team') && messageLower.includes('performance')) || messageLower.includes('assignee')) {
      const { rows } = await pool.query(
        `SELECT assigned_to, 
                COUNT(*) as total_incidents,
                COUNT(CASE WHEN LOWER(status) LIKE '%closed%' THEN 1 END) as closed_incidents,
                COUNT(CASE WHEN LOWER(status) LIKE '%open%' THEN 1 END) as open_incidents
         FROM incidents 
         WHERE assigned_to IS NOT NULL AND assigned_to != '' 
         GROUP BY assigned_to 
         ORDER BY total_incidents DESC`
      );
      if (rows.length > 0) {
        const teamStats = rows.map(r => `${r.assigned_to}: ${r.total_incidents} total (${r.closed_incidents} closed, ${r.open_incidents} open)`).join('\n• ');
        response = `Team performance stats:\n• ${teamStats}`;
      } else {
        response = "No team assignment data found.";
      }
      
    } else if (messageLower.includes('priority') && messageLower.includes('breakdown')) {
      const { rows } = await pool.query(
        `SELECT priority, COUNT(*) as count 
         FROM incidents 
         WHERE priority IS NOT NULL AND priority != '' 
         GROUP BY priority 
         ORDER BY count DESC`
      );
      if (rows.length > 0) {
        const priorityList = rows.map(r => `${r.priority}: ${r.count}`).join(', ');
        response = `Priority breakdown: ${priorityList}`;
      } else {
        response = "No priority data found.";
      }
      
    } else if (messageLower.includes('status') && messageLower.includes('breakdown')) {
      const { rows } = await pool.query(
        `SELECT status, COUNT(*) as count 
         FROM incidents 
         WHERE status IS NOT NULL AND status != '' 
         GROUP BY status 
         ORDER BY count DESC`
      );
      if (rows.length > 0) {
        const statusList = rows.map(r => `${r.status}: ${r.count}`).join(', ');
        response = `Status breakdown: ${statusList}`;
      } else {
        response = "No status data found.";
      }
      
    } else if (messageLower.includes('help') || messageLower.includes('what can') || messageLower.includes('commands')) {
      response = `You can ask me about:
      • Total incident count: "How many total incidents?"
      • Monthly counts: "How many incidents in January?"
      • Open incidents: "How many open incidents?"
      • Closed incidents: "How many closed incidents?"
      • High priority: "Show high priority incidents"
      • Categories: "Show incidents by category"
      • Assignees: "Show incidents by assignee"
      • Recent incidents: "Show latest incidents"
      • Time-based: "incidents today/this week/this month"
      • Resolution time: "Average resolution time"
      • Breakdowns: "Priority breakdown" or "Status breakdown"`;
      
    } else {
      // Fallback to general search
      const searchTerms = messageLower.split(' ').filter(term => term.length > 2);
      const searchQuery = `
        SELECT incident_id, title, description, category, priority, status, 
               assigned_to, created_date
        FROM incidents 
        WHERE (
          ${searchTerms.map((_, i) => `(
            LOWER(title) LIKE $${i * 2 + 1} OR 
            LOWER(description) LIKE $${i * 2 + 2} OR
            LOWER(category) LIKE $${i * 2 + 1} OR
            LOWER(priority) LIKE $${i * 2 + 2} OR
            LOWER(status) LIKE $${i * 2 + 1}
          )`).join(' OR ')}
        )
        ORDER BY created_date DESC 
        LIMIT 10
      `;
      
      const params = [];
      searchTerms.forEach(term => {
        params.push(`%${term}%`, `%${term}%`);
      });
      
      const { rows } = await pool.query(searchQuery, params);
      
      if (rows.length === 0) {
        response = "I couldn't find any incidents matching your query. Try asking 'help' to see what I can do.";
      } else {
        response = `Found ${rows.length} incidents matching your search:`;
        incidents = rows;
      }
    }
    
    res.json({ 
      response: response,
      incidents: incidents
    });
    
  } catch (err) {
    console.error('Chat API error:', err);
    res.status(500).json({ 
      response: 'Sorry, I encountered an error while processing your request. Please try again.',
      error: err.message 
    });
  }
});

// Chat endpoint (legacy)
app.post('/chat', requireAuth, async (req, res) => {
  const q = (req.body.question || '').trim();
  if (!q) return res.json({ answer: 'Please ask a question.' });

  try {
    if (OPENAI_KEY) {
      const qEmb = await getEmbeddingOpenAI(q);
      const { rows } = await pool.query(`SELECT id, incident_id, summary, description, embedding FROM incidents WHERE embedding IS NOT NULL`);
      const candidates = rows
        .map(r => {
          const emb = r.embedding ? JSON.parse(r.embedding) : null;
          const score = emb ? cosine(qEmb, emb) : -1;
          return { ...r, score };
        })
        .sort((a,b)=>b.score - a.score)
        .slice(0,5);

      if (!candidates.length) return res.json({ answer: 'No matching incidents found.' });
      const out = candidates.map(c => ({
        incident_id: c.incident_id || c.id,
        score: Number(c.score.toFixed(4)),
        text: (c.summary || c.description || '').substring(0, 400)
      }));
      return res.json({ answer: out });
    }

    // fallback full-text search
    const terms = q.split(/\s+/).filter(t => t.length>2).slice(0,8).join(' ');
    const sql = `SELECT incident_id, summary, description, ts_rank(to_tsvector(coalesce(summary,'' ) || ' ' || coalesce(description,'')), plainto_tsquery($1)) AS rank
                 FROM incidents
                 WHERE to_tsvector(coalesce(summary,'') || ' ' || coalesce(description,'')) @@ plainto_tsquery($1)
                 ORDER BY rank DESC LIMIT 5`;
    const { rows } = await pool.query(sql, [terms]);
    if (!rows.length) return res.json({ answer: 'No matching incidents found.' });
    const out = rows.map(r => `${r.incident_id} — ${((r.summary || r.description) || '').substring(0, 400)}`);
    return res.json({ answer: out });

  } catch (err) {
    console.error('chat error', err);
    return res.status(500).json({ answer: 'Server error answering question.' });
  }
});

// Authentication routes
app.post('/api/login', handleLogin);
app.post('/api/logout', handleLogout);
app.get('/api/user', getCurrentUser);

// API endpoint to get real-time stats
app.get('/api/stats', requireAuth, async (req, res) => {
  try {
    // Get basic counts
    const totalResult = await pool.query('SELECT COUNT(*) as count FROM incidents');
    const openResult = await pool.query('SELECT COUNT(*) as count FROM incidents WHERE status = $1', ['Open']);
    const closedResult = await pool.query('SELECT COUNT(*) as count FROM incidents WHERE status = $1', ['Closed']);
    const highPriorityResult = await pool.query('SELECT COUNT(*) as count FROM incidents WHERE priority = $1', ['High']);
    
    // Get recent activity
    const recentResult = await pool.query(`
      SELECT COUNT(*) as count 
      FROM incidents 
      WHERE created_date >= NOW() - INTERVAL '7 days'
    `);
    
    res.json({
      success: true,
      summary: {
        total_incidents: parseInt(totalResult.rows[0].count),
        open_incidents: parseInt(openResult.rows[0].count),
        closed_incidents: parseInt(closedResult.rows[0].count),
        high_priority: parseInt(highPriorityResult.rows[0].count),
        recent_activity: parseInt(recentResult.rows[0].count)
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error fetching stats:', error);
    res.status(500).json({ 
      error: 'Failed to fetch statistics',
      details: error.message 
    });
  }
});

// Serve main pages
app.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, 'login_modern.html'));
});

app.get('/', requireAuth, (req, res) => {
  res.sendFile(path.join(__dirname, 'upload_modern.html'));
});

app.get('/chat', requireAuth, (req, res) => {
  res.sendFile(path.join(__dirname, 'chat_modern.html'));
});

// Admin dashboard (restricted to admin role)
app.get('/admin', requireRole(['Administrator']), (req, res) => {
  res.sendFile(path.join(__dirname, 'admin_dashboard.html'));
});

// Manager dashboard (restricted to manager role)
app.get('/manager-dashboard', requireRole(['IT Manager', 'Administrator']), (req, res) => {
  res.send(`
    <html>
      <head><title>Manager Dashboard</title></head>
      <body style="font-family: Arial, sans-serif; padding: 20px;">
        <h1>📊 Manager Dashboard</h1>
        <p>Welcome, ${req.session.user.username}!</p>
        <div style="margin: 20px 0;">
          <a href="/chat" style="margin-right: 10px;">Analytics</a>
          <a href="/" style="margin-right: 10px;">Upload Data</a>
          <a href="/api/logout" style="margin-right: 10px;">Logout</a>
        </div>
        <h3>Management Functions:</h3>
        <ul>
          <li>Team Performance</li>
          <li>Incident Trends</li>
          <li>Resource Allocation</li>
          <li>Reporting</li>
        </ul>
      </body>
    </html>
  `);
});

app.get('/health', (req, res) => res.json({ ok: true }));

// graceful shutdown
function shutdown() {
  console.log('Shutting down');
  pool.end().then(()=>process.exit(0)).catch(()=>process.exit(1));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

const PORT = process.env.PORT || 3000;
app.listen(PORT, ()=>console.log(`Server listening on ${PORT}`));