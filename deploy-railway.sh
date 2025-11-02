#!/bin/bash

echo "🚀 Incident Management System Deployment Script"
echo "=============================================="

# Check if Railway CLI is installed
if ! command -v railway &> /dev/null; then
    echo "📦 Installing Railway CLI..."
    npm install -g @railway/cli
fi

echo "🔑 Please login to Railway..."
railway login

echo "🚀 Initializing Railway project..."
railway init

echo "🗄️ Adding PostgreSQL database..."
railway add --plugin postgresql

echo "⚙️ Setting environment variables..."
echo "Note: Railway will automatically set database environment variables"
echo "You may need to set additional variables in the Railway dashboard"

echo "🚀 Deploying to Railway..."
railway up

echo "✅ Deployment complete!"
echo "📱 Your app will be available at the URL shown above"
echo "⚙️ Don't forget to set any additional environment variables in Railway dashboard"