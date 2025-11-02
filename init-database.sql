-- Database initialization script for Railway deployment
-- This creates the required tables for the incident management system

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
);

CREATE TABLE IF NOT EXISTS incident_embeddings (
  id SERIAL PRIMARY KEY,
  incident_id VARCHAR(100),
  content_type VARCHAR(50),
  content TEXT,
  embedding_data TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Insert sample incidents for testing
INSERT INTO incidents (incident_id, title, description, category, priority, status, assigned_to, reporter, created_date, updated_date, resolution, embedding_data) VALUES
('INC-001', 'Login system down', 'Users unable to log in to the main application', 'Authentication', 'High', 'Open', 'John Smith', 'Alice Johnson', NOW() - INTERVAL '2 days', NOW() - INTERVAL '1 day', NULL, '["login", "authentication", "system", "down", "users", "unable"]'),
('INC-002', 'Slow database queries', 'Database performance issues affecting user experience', 'Database', 'Medium', 'In Progress', 'Bob Wilson', 'Carol Davis', NOW() - INTERVAL '3 days', NOW(), 'Investigating query optimization', '["database", "performance", "slow", "queries", "optimization"]'),
('INC-003', 'Email notifications not working', 'Users not receiving email notifications for updates', 'Email', 'High', 'Open', 'Sarah Lee', 'Mike Brown', NOW() - INTERVAL '1 day', NOW(), NULL, '["email", "notifications", "not", "working", "users", "updates"]'),
('INC-004', 'UI layout broken on mobile', 'Mobile responsive design issues on various screens', 'UI/UX', 'Low', 'Closed', 'Tom Wilson', 'Lisa Chen', NOW() - INTERVAL '5 days', NOW() - INTERVAL '1 day', 'Fixed CSS media queries', '["ui", "layout", "mobile", "responsive", "design", "css"]'),
('INC-005', 'API rate limiting issues', 'External API calls being rate limited affecting functionality', 'API', 'Medium', 'In Progress', 'David Kim', 'Jennifer White', NOW() - INTERVAL '4 days', NOW(), 'Implementing exponential backoff', '["api", "rate", "limiting", "external", "calls", "functionality"]');

-- Insert corresponding embeddings
INSERT INTO incident_embeddings (incident_id, content_type, content, embedding_data, created_at) VALUES
('INC-001', 'combined', 'Login system down Users unable to log in to the main application', '["login", "system", "down", "users", "unable", "main", "application", "authentication"]', NOW() - INTERVAL '2 days'),
('INC-002', 'combined', 'Slow database queries Database performance issues affecting user experience', '["slow", "database", "queries", "performance", "issues", "affecting", "user", "experience"]', NOW() - INTERVAL '3 days'),
('INC-003', 'combined', 'Email notifications not working Users not receiving email notifications for updates', '["email", "notifications", "not", "working", "users", "receiving", "updates"]', NOW() - INTERVAL '1 day'),
('INC-004', 'combined', 'UI layout broken on mobile Mobile responsive design issues on various screens', '["ui", "layout", "broken", "mobile", "responsive", "design", "issues", "screens"]', NOW() - INTERVAL '5 days'),
('INC-005', 'combined', 'API rate limiting issues External API calls being rate limited affecting functionality', '["api", "rate", "limiting", "issues", "external", "calls", "functionality"]', NOW() - INTERVAL '4 days');

-- Create indexes for better performance
CREATE INDEX IF NOT EXISTS idx_incidents_category ON incidents(category);
CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents(status);
CREATE INDEX IF NOT EXISTS idx_incidents_priority ON incidents(priority);
CREATE INDEX IF NOT EXISTS idx_incidents_created_date ON incidents(created_date);
CREATE INDEX IF NOT EXISTS idx_incident_embeddings_incident_id ON incident_embeddings(incident_id);

-- Display success message
SELECT 'Database initialized successfully with sample data!' as message;