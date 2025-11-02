#!/bin/bash

echo "🧪 Comprehensive Chat API Testing"
echo "================================="

BASE_URL="https://scintillating-determination-production.up.railway.app"
COOKIE_JAR="/tmp/incident_mgmt_test_cookies.txt"

# Login
echo "🔑 Logging in..."
curl -s -c "$COOKIE_JAR" \
  -X POST \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"admin123"}' \
  "$BASE_URL/api/login" > /dev/null

echo ""
echo "📋 Testing Chat Queries:"
echo "========================"

# Test queries
queries=(
    "How many total incidents?"
    "What is the average resolution time?"
    "Show incidents by category"
    "Recent incidents this week"
    "Team performance stats"
    "High priority incidents"
    "Open incidents"
    "Closed incidents"
    "Priority breakdown"
    "Status breakdown"
)

for query in "${queries[@]}"; do
    echo ""
    echo "❓ Query: $query"
    response=$(curl -s -b "$COOKIE_JAR" \
        -X POST \
        -H "Content-Type: application/json" \
        -d "{\"message\":\"$query\"}" \
        "$BASE_URL/api/chat")
    
    # Extract just the response part for cleaner output
    if echo "$response" | grep -q '"error"'; then
        echo "❌ Error: $(echo "$response" | jq -r '.error // .response')"
    else
        echo "✅ Response: $(echo "$response" | jq -r '.response')"
    fi
done

# Clean up
rm -f "$COOKIE_JAR"

echo ""
echo "🏁 Testing complete!"