// Authentication middleware and session management
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcrypt');

// Demo users database (in production, this would be a real database)
const demoUsers = {
    'admin': {
        password: 'admin123', // In production, this would be hashed
        role: 'Administrator',
        permissions: ['read', 'write', 'admin', 'delete'],
        dashboardUrl: '/admin-dashboard'
    },
    'manager': {
        password: 'manager123',
        role: 'IT Manager', 
        permissions: ['read', 'write', 'manage'],
        dashboardUrl: '/manager-dashboard'
    },
    'support': {
        password: 'support123',
        role: 'Support Agent',
        permissions: ['read', 'write'],
        dashboardUrl: '/'
    },
    'analyst': {
        password: 'analyst123',
        role: 'Data Analyst',
        permissions: ['read'],
        dashboardUrl: '/chat'
    }
};

// Session configuration
const sessionConfig = {
    secret: 'incident-mgmt-secret-key-2025',
    resave: false,
    saveUninitialized: false,
    cookie: { 
        secure: false, // Set to true in production with HTTPS
        maxAge: 24 * 60 * 60 * 1000 // 24 hours
    }
};

// Authentication middleware
function requireAuth(req, res, next) {
    if (req.session && req.session.user) {
        return next();
    } else {
        return res.redirect('/login');
    }
}

// Role-based access control
function requireRole(roles) {
    return (req, res, next) => {
        if (req.session && req.session.user) {
            const userRole = req.session.user.role;
            if (roles.includes(userRole)) {
                return next();
            } else {
                return res.status(403).json({ error: 'Insufficient permissions' });
            }
        } else {
            return res.redirect('/login');
        }
    };
}

// Login route handler
async function handleLogin(req, res) {
    const { username, password, remember } = req.body;
    
    try {
        // Check if user exists
        const user = demoUsers[username.toLowerCase()];
        
        if (!user) {
            return res.status(401).json({ 
                success: false, 
                message: 'Invalid username or password' 
            });
        }
        
        // In production, use bcrypt.compare for hashed passwords
        // const isValidPassword = await bcrypt.compare(password, user.hashedPassword);
        const isValidPassword = password === user.password;
        
        if (!isValidPassword) {
            return res.status(401).json({ 
                success: false, 
                message: 'Invalid username or password' 
            });
        }
        
        // Create session
        req.session.user = {
            username: username,
            role: user.role,
            permissions: user.permissions,
            loginTime: new Date().toISOString()
        };
        
        // Set session expiry based on "remember me"
        if (remember) {
            req.session.cookie.maxAge = 30 * 24 * 60 * 60 * 1000; // 30 days
        }
        
        res.json({
            success: true,
            message: `Welcome ${user.role}!`,
            user: {
                username: username,
                role: user.role,
                permissions: user.permissions
            },
            redirectUrl: user.dashboardUrl
        });
        
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Internal server error' 
        });
    }
}

// Logout route handler
function handleLogout(req, res) {
    req.session.destroy((err) => {
        if (err) {
            console.error('Logout error:', err);
            return res.status(500).json({ 
                success: false, 
                message: 'Error logging out' 
            });
        }
        
        res.clearCookie('connect.sid'); // Clear session cookie
        res.json({ 
            success: true, 
            message: 'Logged out successfully' 
        });
    });
}

// Get current user info
function getCurrentUser(req, res) {
    if (req.session && req.session.user) {
        res.json({
            success: true,
            user: req.session.user
        });
    } else {
        res.status(401).json({
            success: false,
            message: 'Not authenticated'
        });
    }
}

// Check if user has specific permission
function hasPermission(req, permission) {
    return req.session && 
           req.session.user && 
           req.session.user.permissions.includes(permission);
}

module.exports = {
    sessionConfig,
    requireAuth,
    requireRole,
    handleLogin,
    handleLogout,
    getCurrentUser,
    hasPermission,
    demoUsers
};