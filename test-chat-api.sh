#!/bin/bash

echo "🧪 Testing Chat API with Authentication"
echo "======================================"

BASE_URL="https://scintillating-determination-production.up.railway.app"

# Create a session file to store cookies
COOKIE_JAR="/tmp/incident_mgmt_cookies.txt"

echo "🔑 Step 1: Logging in as admin..."
LOGIN_RESPONSE=$(curl -s -c "$COOKIE_JAR" \
  -X POST \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"admin123"}' \
  "$BASE_URL/api/login")

echo "📋 Login response: $LOGIN_RESPONSE"

echo ""
echo "💬 Step 2: Testing chat API..."
CHAT_RESPONSE=$(curl -s -b "$COOKIE_JAR" \
  -X POST \
  -H "Content-Type: application/json" \
  -d '{"message": "How many total incidents?"}' \
  "$BASE_URL/api/chat")

echo "🤖 Chat response: $CHAT_RESPONSE"

echo ""
echo "📊 Step 3: Testing stats API..."
STATS_RESPONSE=$(curl -s -b "$COOKIE_JAR" \
  -X GET \
  "$BASE_URL/api/stats")

echo "📈 Stats response: $STATS_RESPONSE"

# Clean up
rm -f "$COOKIE_JAR"

echo ""
echo "✅ Test complete!"