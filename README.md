# 🚀 Incident Management System

A comprehensive incident management system with Excel/CSV data ingestion, AI-powered search, and interactive chat interface.

## ✨ Features

- **📤 Excel/CSV Upload**: Bulk import incident data from Excel or CSV files
- **💬 AI-Powered Chat**: Intelligent chatbot for querying incident data
- **📊 Real-time Statistics**: Dashboard with incident metrics and analytics
- **🔍 Advanced Search**: Text-based search with intelligent filtering
- **📱 Responsive Design**: Mobile-friendly interface
- **🗄️ PostgreSQL Database**: Robust data storage with full-text search
- **🔌 REST API**: Complete API for integration with other systems

## 🛠️ Technology Stack

- **Backend**: Node.js, Express.js
- **Database**: PostgreSQL
- **Frontend**: HTML5, CSS3, JavaScript (Vanilla)
- **File Processing**: xlsx, multer
- **Search**: Natural language processing, text-based similarity
- **Optional AI**: OpenAI integration (fallback available)

## 📋 Prerequisites

Before running this application, make sure you have:

- Node.js (>=16)
- PostgreSQL database
- npm or yarn package manager

## 🚀 Quick Start

### 1. Clone and Install

```bash
git clone <your-repo>
cd incident_mgmt
npm install
```

### 2. Environment Configuration

Create a `.env` file in the root directory:

```env
# Database Configuration
PGHOST=localhost
PGUSER=postgres
PGPASSWORD=your_password
PGDATABASE=postgres
PGPORT=5432

# Server Configuration
PORT=3000

# Optional: OpenAI API (for enhanced AI features)
OPENAI_API_KEY=your_openai_api_key_here
```

### 3. Initialize Database

```bash
# Initialize database tables
node tools/ingest-excel.js --init
```

### 4. Start the Server

```bash
# Production
npm start

# Development (with auto-restart)
npm run dev
```

The application will be available at:
- **Main Upload Interface**: http://localhost:3000/
- **Chat Interface**: http://localhost:3000/chat
- **API Documentation**: http://localhost:3000/api/incidents

## 📂 Project Structure

```
incident_mgmt/
├── server.js                 # Main Express server
├── package.json              # Dependencies and scripts
├── .env                      # Environment variables
├── upload.html              # File upload interface
├── chat.html               # Chat interface
├── sample_incidents.csv    # Sample data file
├── tools/
│   └── ingest-excel.js     # Excel/CSV processing tool
├── public/
│   ├── style.css           # Main stylesheet
│   └── app.js             # Frontend JavaScript
└── uploads/               # Uploaded files storage
```

## 📊 Data Format

### Supported Column Names

The system automatically maps these column names from your Excel/CSV files:

| Field | Supported Column Names |
|-------|----------------------|
| **Incident ID** | `Incident ID`, `incident_id`, `ID` |
| **Title** | `Title`, `title`, `Subject` |
| **Description** | `Description`, `description`, `Details` |
| **Category** | `Category`, `category`, `Type` |
| **Priority** | `Priority`, `priority` (High/Medium/Low) |
| **Status** | `Status`, `status` (Open/Closed/In Progress) |
| **Assigned To** | `Assigned To`, `assigned_to`, `Assignee` |
| **Reporter** | `Reporter`, `reporter`, `Created By` |
| **Created Date** | `Created Date`, `created_date`, `Date` |
| **Updated Date** | `Updated Date`, `updated_date`, `Modified` |
| **Resolution** | `Resolution`, `resolution`, `Solution` |

### Sample CSV Format

```csv
Incident ID,Title,Description,Category,Priority,Status,Assigned To,Reporter,Created Date,Resolution
INC-001,Login system down,Users unable to log in,Authentication,High,Open,John Smith,Alice Johnson,2023-10-01,
INC-002,Slow database queries,Performance issues,Database,Medium,In Progress,Bob Wilson,Carol Davis,2023-10-02,
```

## 🔧 Usage Guide

### 1. Upload Incident Data

1. Navigate to http://localhost:3000/
2. Drag and drop your Excel/CSV file or click to browse
3. Click "Upload & Process" 
4. View processing results and statistics

### 2. Query Incidents via Chat

1. Go to http://localhost:3000/chat
2. Use natural language queries like:
   - "Show me high priority incidents"
   - "What are the open incidents?"
   - "Find incidents in the Authentication category"
   - "Statistics for last month"

### 3. Command Line Tools

```bash
# Process Excel/CSV file via command line
node tools/ingest-excel.js path/to/your/file.xlsx

# View database statistics
node tools/ingest-excel.js --stats

# Initialize database only
node tools/ingest-excel.js --init
```

## 🌐 API Endpoints

### GET /api/incidents
Get all incidents with optional filtering

**Query Parameters:**
- `category` - Filter by category
- `status` - Filter by status  
- `priority` - Filter by priority
- `limit` - Maximum number of results (default: 50)

**Example:**
```bash
curl "http://localhost:3000/api/incidents?status=Open&priority=High&limit=10"
```

### POST /api/chat
Query incidents using natural language

**Request Body:**
```json
{
  "message": "Show me high priority incidents"
}
```

**Response:**
```json
{
  "response": "Found 5 high priority incidents...",
  "incidents": [...]
}
```

### GET /api/stats
Get incident statistics and metrics

**Response:**
```json
{
  "summary": {
    "total_incidents": 100,
    "open_incidents": 25,
    "closed_incidents": 75,
    "high_priority": 15
  },
  "categories": [...]
}
```

### POST /upload-excel
Upload and process Excel/CSV files

**Form Data:**
- `file` - Excel or CSV file

## 🎯 Features in Detail

### Intelligent Search
- **Text Matching**: Searches across title, description, category, and resolution
- **Keyword Extraction**: Automatically extracts and indexes relevant keywords
- **Contextual Responses**: Generates appropriate responses based on query type

### Data Processing
- **Auto-mapping**: Automatically maps various column name formats
- **Data Validation**: Validates and cleans imported data
- **Duplicate Handling**: Updates existing incidents based on Incident ID
- **Error Reporting**: Detailed error reporting for failed imports

### User Interface
- **Drag & Drop**: Intuitive file upload with drag and drop support
- **Real-time Updates**: Live statistics and progress indicators
- **Responsive Design**: Works on desktop, tablet, and mobile devices
- **Progressive Enhancement**: Works with and without JavaScript

## 🐛 Troubleshooting

### Common Issues

**Database Connection Error**
```bash
# Check PostgreSQL is running
brew services start postgresql
# or
sudo systemctl start postgresql
```

**Upload Fails**
- Ensure file format is .xlsx, .xls, or .csv
- Check file size is under 10MB
- Verify column names match supported formats

**Search Returns No Results**
- Check if data has been uploaded
- Try broader search terms
- Verify incidents exist in database

### Development

```bash
# Run in development mode with auto-restart
npm run dev

# Check database contents
node tools/ingest-excel.js --stats

# Clear all data (be careful!)
# Connect to PostgreSQL and run: TRUNCATE incidents, incident_embeddings;
```

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests if applicable
5. Submit a pull request

## 📝 License

This project is licensed under the MIT License.

## 🆘 Support

For support or questions:
1. Check the troubleshooting section
2. Review the API documentation
3. Check server logs for error details
4. Ensure all environment variables are correctly set

## 🔮 Future Enhancements

- **Vector Search**: Advanced similarity search with embeddings
- **Report Generation**: Automated incident reports
- **Email Notifications**: Alert system for critical incidents
- **Role-based Access**: User authentication and authorization
- **Advanced Analytics**: Machine learning insights
- **Integration APIs**: Webhooks and third-party integrations

---

**Made with ❤️ for efficient incident management**
