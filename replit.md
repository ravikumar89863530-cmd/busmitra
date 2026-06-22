# BusMitra - School Transport Management System

A complete, multi-school admin panel for managing school transport operations.

## Overview

BusMitra is a full-featured React + Vite web application backed by Supabase. It allows school administrators to manage students, parents, drivers, buses, routes, and staff — all with data isolation per school via Supabase Row Level Security (RLS).

## Tech Stack

- **Frontend**: React 18, TypeScript, Vite
- **Styling**: Tailwind CSS + shadcn/ui components
- **Routing**: wouter
- **Forms**: react-hook-form + zod validation
- **Database**: Supabase (PostgreSQL)
- **CSV Import**: PapaParse

## Setup Instructions

### 1. Create a Supabase Project

Go to [supabase.com](https://supabase.com) and create a new project.

### 2. Run the Database Schema

In your Supabase project, open the **SQL Editor** and run the contents of `supabase-schema.sql`. This creates all required tables with RLS policies.

### 3. Add Environment Secrets

In Replit Secrets, add:
- `VITE_SUPABASE_URL` — your Supabase project URL (e.g. `https://xxxx.supabase.co`)
- `VITE_SUPABASE_ANON_KEY` — your Supabase anon/public key

### 4. Configure School ID

After running the schema, a demo school is created with ID:
`a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11`

The app automatically stores the school ID in localStorage. Update the sample school in Supabase with your real school details, or insert a new school and update the ID in the code.

## Modules

1. **Dashboard** — Live stats: students, parents, drivers, buses, routes, staff
2. **Students** — Full CRUD + CSV bulk import
3. **Parents** — Full CRUD
4. **Drivers** — Full CRUD + license expiry warnings
5. **Buses** — Full CRUD + driver/route assignment
6. **Routes** — Full CRUD with pickup/drop points
7. **Staff Members** — Full CRUD

## User Preferences

- Professional admin dashboard UI
- Mobile responsive layout
- Real-time Supabase data (no mock data)
- Multi-school data isolation via school_id
