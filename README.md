# ❄️ WinterGrid

### Plan Smarter. Travel Safer. Stay Ahead of Winter.

**A winter-aware travel and outdoor activity planning platform powered by live environmental forecasts, route optimization, and an event-driven AWS architecture.**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-WinterGrid-0D9488?style=for-the-badge)](https://wintergrid.amplify.app/)
[![AWS](https://img.shields.io/badge/AWS-Serverless-FF9900?style=for-the-badge&logo=amazonwebservices&logoColor=white)](#aws-architecture)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)](#technology-stack)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](#technology-stack)
[![Tests](https://img.shields.io/badge/Automated%20Tests-78%20passed-16A34A?style=for-the-badge)](#testing-and-verification)
[![License: MIT](https://img.shields.io/badge/License-MIT-2563EB?style=for-the-badge)](LICENSE)

Built for the **WeMakeDevs AWS Winter Hacks — Bharat Builds Tour**.

[Explore WinterGrid](https://wintergrid.amplify.app/) · [Features](#core-modules) · [Architecture](#aws-architecture) · [Quick Start](#getting-started) · [Screenshots](#product-showcase)

> WinterGrid provides experimental, forecast-based planning guidance. Recommendations cannot guarantee road safety, predict accidents or replace official weather warnings, traffic advice or medical guidance.

<!-- Optional project banner: add screenshots/banner.png, then uncomment:
![WinterGrid — winter-aware travel and outdoor planning](screenshots/banner.png)
-->

## Table of contents

- [Overview](#overview)
- [Problem and solution](#problem-and-solution)
- [Core modules](#core-modules)
- [Product showcase](#product-showcase)
- [Decision engine](#decision-engine)
- [AWS architecture](#aws-architecture)
- [Technology stack](#technology-stack)
- [Data providers](#data-providers)
- [Getting started](#getting-started)
- [Using WinterGrid](#using-wintergrid)
- [Repository structure](#repository-structure)
- [API reference](#api-reference)
- [Data model](#data-model)
- [Cloud deployment](#cloud-deployment)
- [Testing and verification](#testing-and-verification)
- [Security, privacy and cost controls](#security-privacy-and-cost-controls)
- [Limitations and future scope](#limitations-and-future-scope)
- [Contributing and credits](#contributing-and-credits)
- [License](#license)

## Overview

WinterGrid helps individuals decide when to drive, when to spend time outdoors and how to organize trips involving several destinations. It evaluates the conditions that users are expected to encounter at the scheduled time and location, using weather, visibility, air pollution and road-routing data.

Its four integrated modules cover route comparison, activity scheduling, itinerary optimization and proactive monitoring. Users can save plans and receive updates when forecasts or suggested schedules change, even after closing the website.

| | Capability |
| --- | --- |
| 🗺️ | Compare real road routes and departure windows |
| 🌫️ | Assess fog, visibility, temperature, wind, precipitation and pollution |
| 🌿 | Rank complete outdoor activity windows |
| 📍 | Optimize trips involving up to five destinations |
| 🔔 | Automatically monitor saved plans and deliver opt-in email alerts |
| ☁️ | Use a deployed AWS serverless backend with persistent personal accounts |

**Live application:** [wintergrid.amplify.app](https://wintergrid.amplify.app/)

## Problem and solution

Winter fog reduces visibility, poor air quality can increase outdoor exposure, and conditions can change substantially during a journey. A route that looks suitable at departure may encounter different conditions further along the road. Planning several visits also introduces timing constraints that are difficult to evaluate manually.

WinterGrid brings these considerations into one public-use application.

| Challenge | WinterGrid approach |
| --- | --- |
| Uncertain road visibility | Evaluate forecasts at estimated route checkpoint times |
| Changing pollution and weather | Compare full outdoor activity windows |
| Complex multi-stop trips | Optimize stop order and timing under real-world constraints |
| Forecast changes after planning | Monitor saved plans automatically and notify the user |
| Fragmented information | Combine weather, air quality, maps and recommendations in one interface |

```mermaid
flowchart LR
    A["User location and plan"] --> D["Time-aware planning engine"]
    B["Weather and air quality forecasts"] --> D
    C["Road routes and estimated travel times"] --> D
    D --> E["Compare feasible options"]
    E --> F["Explain recommendations"]
    F --> G["Save selected plan"]
    G --> H["JourneyWatch"]
    H --> I["Significant-change alerts"]
```

## Core modules

### 1. FogGuard — Weather-aware road travel

FogGuard compares real road alternatives and departure times using weather conditions along each route. A forecast at the origin alone cannot represent an entire journey, so the engine estimates when each checkpoint will be reached.

**Capabilities**

- Select an origin and destination through search, coordinates or map controls.
- Compare up to four distinct routes when available from OSRM.
- Evaluate candidate departures at 30-minute intervals within a window of up to three hours.
- Match route checkpoint arrival times with forecast visibility, particles, cold, wind and precipitation.
- Display original and recommended alternatives with travel duration, distance and modeled concern.
- Exclude unsuitable or inadequately supported candidates from recommendations.

```mermaid
flowchart TD
    A["Origin + destination + departure window"] --> B["Fetch OSRM road alternatives"]
    B --> C["Estimate route checkpoint times"]
    C --> D["Match each candidate to hourly forecasts"]
    D --> E["Calculate duration-weighted concern"]
    E --> F{"Eligible forecast and route?"}
    F -->|Yes| G["Rank feasible alternatives"]
    F -->|No| H["Flag missing data or unsuitable conditions"]
    G --> I["Show route, departure and trade-offs"]
    H --> I
```

**Open:** [FogGuard](https://wintergrid.amplify.app/app/travel) 

### 2. SmogSense — Outdoor activity scheduling

SmogSense compares whole activity periods using the expected environmental conditions throughout the activity.

**Capabilities**

- Choose a location, desired time, activity duration and available time window.
- Evaluate candidate starts at 15-minute intervals.
- Compare PM2.5, PM10, temperature, visibility, wind and precipitation.
- Show the original period alongside the suggested period and supporting charts.
- Explain trade-offs when environmental factors improve or worsen together.

```mermaid
flowchart TD
    A["Location + desired start + duration"] --> B["Fetch hourly weather and air forecasts"]
    A --> C["Generate feasible activity windows"]
    B --> D["Score each complete window"]
    C --> D
    D --> E{"Future window with reliable inputs?"}
    E -->|Yes| F["Rank by concern, then time"]
    E -->|No| G["Show data or eligibility limitation"]
    F --> H["Compare original and suggested windows"]
    G --> H
```

**Open:** [SmogSense](https://wintergrid.amplify.app/app/air)

### 3. TripShield — Multi-stop itinerary optimization

TripShield optimizes trips of one to five visits while respecting the user's schedule. It combines road travel estimates, environmental exposure and practical constraints.

**Capabilities**

- Add multiple destinations, visit durations and an optional return journey.
- Set opening and closing times, appointments and a final deadline.
- Compare possible stop orders and flexible departure times.
- Allow for waiting time and sheltered visits when calculating exposure.
- Compare original and optimized timelines, map routes, duration and concern.
- Preview an editable suggested itinerary before saving it.

```mermaid
flowchart TD
    A["Destinations + time constraints"] --> B["Build directed road travel matrix"]
    B --> C["Enumerate stop orders and departure times"]
    C --> D["Simulate travel, visits, waits and return"]
    D --> E{"All timing constraints met?"}
    E -->|No| F["Reject infeasible candidate"]
    E -->|Yes| G["Calculate exposure and travel penalties"]
    G --> H["Rank eligible itineraries"]
    H --> I["Compare original and suggested schedules"]
    I --> J["User reviews, edits and saves"]
```

**Open:** [TripShield](https://wintergrid.amplify.app/app/trip)

### 4. JourneyWatch — Proactive plan monitoring

JourneyWatch re-evaluates saved plans against refreshed forecasts and detects material changes. The AWS scheduler continues working when the browser is closed.

**Capabilities**

- Enable, pause, resume, disable or manually refresh monitoring.
- Compare current forecasts against the previous plan assessment.
- Detect material deterioration, weather hazards, missing data and changed recommendations.
- Preserve already-started legs and allow the user to accept or reject proposals.
- Store persistent in-app notifications and support confirmed, opt-in email delivery.
- Prevent duplicate alerts and overlapping refresh work.

```mermaid
flowchart TD
    A["Save plan and enable monitoring"] --> B["DynamoDB Plans: next check"]
    S["EventBridge Scheduler: every 5 min"] --> L["Refresh Lambda"]
    B --> L
    L --> C{"Active plan due?"}
    C -->|No| Z["Skip"]
    C -->|Yes| D["Acquire refresh lease and re-check plan"]
    D --> E["Fetch or reuse forecasts"]
    E --> F{"Significant change?"}
    F -->|No| G["Update check time"]
    F -->|Yes| H["Persist in-app alert"]
    H --> I{"Confirmed opt-in and within limits?"}
    I -->|Yes| J["Publish to private SNS topic"]
    J --> K["Email notification"]
    I -->|No| M["Keep in-app alert"]
    H --> N["User reviews proposal"]
    N --> O["Accept after revalidation or reject"]
    G --> P["Schedule next eligible check"]
    K --> P
    M --> P
```

Normal active-plan checks occur at approximately 30-minute intervals; the scheduler itself runs every five minutes. A provider failure can trigger a shorter retry interval. Alerts normally have a 60-minute per-plan cooldown. Recommendations never silently replace user plans.

**Open:** [JourneyWatch](https://wintergrid.amplify.app/app/watch)

### Supporting features

- Personalized dashboard, current weather and air-quality reports.
- Browser geolocation with manual location selection and draggable map pins.
- Personal plan history, saved-plan editing and notification read status.
- Cognito email verification, sign-in and password recovery in production.
- Editable display name, real-time password requirements and password visibility control.
- Responsive desktop/mobile layouts and structured loading skeletons.
- Local account and guest flows plus an explicit, isolated development demo.

## Product showcase

The following slots are reserved for real screenshots from the live application. Capture screenshots with test data and remove private email addresses, account identifiers or subscription links before committing them.

<!-- Maintainer: add the image files under screenshots/. Replace each placeholder table row
     with its matching image row from the HTML comment, removing the comment markers. -->

### Landing page and dashboard

## 📸 Product Showcase

### 🏠 Landing Page & Dashboard

<table>
  <tr>
    <th width="50%">Landing Page</th>
    <th width="50%">Personalized Dashboard</th>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="screenshots/landing.png" alt="WinterGrid Landing Page" width="100%">
    </td>
    <td width="50%" align="center">
      <img src="screenshots/dashboard.png" alt="WinterGrid Dashboard" width="100%">
    </td>
  </tr>
</table>

### 🌫️ Route Planning & Outdoor Activities

<table>
  <tr>
    <th width="50%">FogGuard</th>
    <th width="50%">SmogSense</th>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="screenshots/fogguard.png" alt="FogGuard Route Comparison" width="100%">
    </td>
    <td width="50%" align="center">
      <img src="screenshots/smogsense.png" alt="SmogSense Outdoor Activity Analysis" width="100%">
    </td>
  </tr>
</table>

### 🗺️ Itinerary Optimization & Monitoring

<table>
  <tr>
    <th width="50%">TripShield</th>
    <th width="50%">JourneyWatch</th>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="screenshots/tripshield.png" alt="TripShield Itinerary Optimization" width="100%">
    </td>
    <td width="50%" align="center">
      <img src="screenshots/journeywatch.png" alt="JourneyWatch Background Monitoring" width="100%">
    </td>
  </tr>
</table>

### 🔐 Authentication & Notifications

<table>
  <tr>
    <th width="50%">Account Creation</th>
    <th width="50%">Profile & Setting</th>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="screenshots/signup.png" alt="WinterGrid Signup and Password Checklist" width="100%">
    </td>
    <td width="50%" align="center">
      <img src="screenshots/profile.png" alt="JourneyWatch In-App Alerts" width="100%">
    </td>
  </tr>
</table>



---

## Decision engine

WinterGrid uses deterministic environmental scoring, time-aware forecast matching and combinatorial itinerary optimization. Its scores are experimental planning indicators; they are neither official AQI values nor calibrated accident probabilities.

### Environmental scoring

Four normalized concern components are combined on a 0–100 scale.

| Environmental factor | Driving | Outdoor activity |
| --- | ---: | ---: |
| Visibility | 65% | 10% |
| Air pollution | 5% | 60% |
| Cold conditions | 10% | 20% |
| Wind and precipitation | 20% | 10% |
| **Total** | **100%** | **100%** |

Lower scores indicate lower modeled concern for the selected activity. The engine uses the larger modeled concern from PM2.5 and PM10 for particles, and the larger modeled concern from wind and precipitation for weather. Visibility, cold and the other components are bounded to the scoring range.

```text
Concern = Σ(component weight × normalized component concern)

Time-weighted concern =
    Σ(interval concern × interval duration) / Σ(interval duration)
```

Forecast intervals are evaluated at expected passage or activity times. Missing or stale required inputs and visibility below the configured critical threshold can make a candidate ineligible. The system presents limitations explicitly.

```mermaid
flowchart LR
    A["Forecast inputs"] --> V["Visibility concern"]
    A --> P["Particle concern"]
    A --> T["Cold concern"]
    A --> W["Wind and precipitation concern"]
    V --> S["Activity-specific weighted score"]
    P --> S
    T --> S
    W --> S
    S --> D["Duration-weighted exposure"]
    D --> R["Eligibility checks and ranking"]
```

### Multi-stop objective

For up to five visits, TripShield can examine up to **5! = 120** destination orders, alongside allowed departure-time alternatives. It first checks schedule feasibility, then evaluates the objective.

```text
Objective =
  exposure
  + 0.25 × driving minutes
  + 0.10 × distance in kilometres
  + 0.03 × waiting minutes
  + 0.02 × departure delay in minutes
```

Exposure combines duration and environmental concern. Indoor visits and sheltered waits are treated differently from outdoor exposure. The objective weights express the current implementation's planning preferences and are not empirically validated safety probabilities.

## AWS architecture

WinterGrid is deployed in **Asia Pacific (Sydney), ap-southeast-2**. It separates interactive user requests from scheduled background refreshes.

```mermaid
flowchart LR
    U["User browser"]
    GH["GitHub main"]
    subgraph FE["Frontend"]
        AMP["AWS Amplify Hosting"]
        WEB["React + TypeScript SPA"]
        MAP["Leaflet / OSM tiles"]
    end
    subgraph AWS["AWS backend — Sydney"]
        COG["Amazon Cognito"]
        GW["API Gateway HTTP API / JWT authorizer"]
        API["API Lambda"]
        REF["Refresh Lambda"]
        SCH["EventBridge Scheduler"]
        DB["DynamoDB: Directory, Forecasts, Plans, Notices"]
        SNS["Amazon SNS: per-user email topics"]
        CW["CloudWatch"]
    end
    EXT["Open-Meteo / CAMS / Photon / OSRM"]
    EMAIL["Confirmed email subscriber"]

    GH -->|CI/CD| AMP
    U -->|HTTPS| AMP
    AMP -->|Serves app| WEB
    WEB <-->|Authentication and tokens| COG
    WEB -->|API request + access JWT| GW
    GW -->|Authorized request| API
    WEB <-->|Interactive maps| MAP
    API <-->|Read and write| DB
    API <-->|Provider requests| EXT
    SCH -->|Every 5 minutes| REF
    REF <-->|Due plans and alerts| DB
    REF <-->|Refresh forecasts| EXT
    API -->|Manage subscription| SNS
    REF -->|Publish eligible alerts| SNS
    SNS --> EMAIL
    API -.->|Logs| CW
    REF -.->|Logs| CW
```

Supporting infrastructure includes AWS IAM, a private encrypted Amazon S3 artifact bucket, AWS SAM and AWS CloudFormation. GitHub commits to the configured production branch trigger Amplify frontend delivery. Backend infrastructure and Lambda updates follow a separate SAM release workflow. Browser requests carry Cognito access tokens; API Gateway validates the tokens before protected business requests reach the backend.

### AWS services

| Service | Role in WinterGrid |
| --- | --- |
| AWS Amplify Hosting | HTTPS SPA hosting and GitHub-connected frontend deployment |
| Amazon Cognito | Registration, email verification, login, recovery and access tokens |
| Amazon API Gateway | HTTP API routing, JWT authorization and restricted CORS |
| AWS Lambda | API execution and independent scheduled plan refresh |
| Amazon DynamoDB | Personal data, forecast caching, saved plans and persistent notifications |
| Amazon EventBridge Scheduler | Recurring background triggers |
| Amazon SNS | Confirmed opt-in email subscriptions and alert publishing |
| Amazon CloudWatch | Lambda logs and operational metrics |
| Amazon S3 | Private encrypted build artifacts |
| AWS IAM | Scoped service permissions |
| AWS CloudFormation | Infrastructure provisioning and reviewed updates |
| AWS SAM | Serverless infrastructure definition, packaging and deployment |

## Technology stack

| Layer | Technologies |
| --- | --- |
| Frontend | React 19, TypeScript, Vite 7, React Router 7, Tailwind CSS 4 |
| UI and forms | TanStack Query, React Hook Form, Zod, Lucide, Recharts |
| Maps | Leaflet, OpenStreetMap |
| Backend | Node.js 24, strict TypeScript, REST-style HTTP API |
| Data persistence | Amazon DynamoDB (AWS), SQLite (local development) |
| Authentication | Amazon Cognito, AWS Amplify JS; local account sessions in development |
| Domain logic | Weighted scoring, forecast interval analysis, constrained itinerary optimization |
| Testing | Vitest, Playwright, ESLint, TypeScript, Lambda package checks |
| Deployment | GitHub, Amplify Hosting, AWS CLI, SAM CLI, CloudFormation, esbuild |

## Data providers

| Provider | Purpose |
| --- | --- |
| [Open-Meteo](https://open-meteo.com/) | Coordinate-specific weather, temperature and visibility forecasts |
| [Open-Meteo Air Quality / CAMS](https://open-meteo.com/en/docs/air-quality-api) | PM2.5, PM10 and other air-quality forecast data |
| [Photon](https://photon.komoot.io/) | Place search and reverse geocoding |
| [OSRM](https://project-osrm.org/) | Road routes, route alternatives, estimated duration and distance |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) | Map data and attribution |
| [Leaflet](https://leafletjs.com/) | Interactive map rendering |

Forecasts are cached to reduce repeated provider requests. The documented cache intervals are 10 minutes for current conditions, 30 minutes for weather forecast data and 90 minutes for air-quality forecasts. Stale or missing values are identified; failed live requests do not silently switch to fabricated data. Provider coverage, terms and rate limits apply. The UI currently presents times in India Standard Time (Asia/Kolkata).

## Getting started

### Prerequisites

- Git
- Node.js **24 or newer** (Node 24 is the AWS runtime target)
- npm
- Internet access for live data providers

An AWS account is optional for ordinary local development. Default local live mode uses SQLite and public data providers without requiring cloud credentials or provider API keys.

### 1. Clone the repository

```bash
git clone https://github.com/Vikhyat-Singh12/WinterGrid.git
cd WinterGrid
```

### 2. Install locked dependencies

```bash
npm ci
```

### 3. Start the frontend and backend

```bash
npm run dev
```

Open **http://localhost:5173** in your browser.

| Local service | Address |
| --- | --- |
| Vite frontend | http://localhost:5173 |
| Node.js backend | http://127.0.0.1:3001 |
| API health through Vite | http://localhost:5173/api/v1/health |

The Vite development server proxies API requests to the backend. Create a local account to save plans, or use the available guest flow to explore permitted features. Local data is kept in a private SQLite database, separate from the production DynamoDB tables.

### 4. Optional environment configuration

The default settings are sufficient for a normal local launch. For custom configuration, consult the repository's `.env.example`. You can copy it to a local, untracked `.env` and adjust the documented settings.

```bash
cp .env.example .env
```

| Variable | Purpose |
| --- | --- |
| `APP_MODE=live` | Local live backend mode |
| `VITE_APP_MODE=live` | Local frontend authentication and API mode |
| `VITE_API_BASE_URL=/api/v1` | API base path |
| `API_PORT` | Local backend port |
| `WEB_PORT` | Local frontend port |
| `ALLOWED_ORIGINS` | Permitted web origins |
| `WEATHER_TTL_MIN` | Weather cache lifetime |
| `AIR_TTL_MIN` | Air-quality cache lifetime |
| `ALERT_COOLDOWN_MIN` | Default notification cooldown |
| `WG_LOCAL_FILE` | Optional SQLite file override |

Keep local credentials, database files, AWS authentication data and private environment files outside version control. Browser-exposed `VITE_*` values must not contain secrets.

### 5. Development commands

| Command | Purpose |
| --- | --- |
| `npm ci` | Reproducibly install dependencies |
| `npm run dev` | Run the local frontend and backend |
| `npm run lint` | ESLint checks |
| `npm run typecheck` | Strict TypeScript validation |
| `npm test` | Unit and integration tests |
| `npm run build` | Production frontend and Lambda bundles |
| `npm run test:e2e:live` | Local isolated Playwright browser checks |
| `npm run verify:live` | Live-provider checks with the local API running |

Browser tests may require a locally available compatible Chrome installation. Live-provider tests require network connectivity and provider availability. Normal local development does not send production SNS email or create AWS resources.

### Troubleshooting

| Symptom | Check |
| --- | --- |
| Port already in use | Stop an existing dev process or adjust the documented ports |
| Dependency installation fails | Confirm Node.js 24+ and retry `npm ci` |
| API unavailable | Check the backend terminal and `/api/v1/health` |
| Browser location denied | Search for a place or use coordinates/map selection |
| Weather or routing unavailable | Check connectivity, forecast coverage and provider limits |
| Local login differs from production | Local accounts and Cognito accounts use separate persistence |
| No scheduled cloud email locally | AWS SNS and EventBridge are production integrations; use local monitoring for development |

## Using WinterGrid

1. Open the live website or local instance.
2. Register and sign in. Production accounts require email verification.
3. Set a forecast location using device location, place search or manual selection.
4. Select FogGuard, SmogSense or TripShield.
5. Enter your actual journey or activity requirements and run the analysis.
6. Compare alternatives and review the supporting data and trade-offs.
7. Save the chosen plan and optionally enable JourneyWatch.
8. Turn on email notifications in Profile if desired and confirm the SNS subscription.
9. Review in-app alerts and proposed changes. Accept or reject changes explicitly.

JourneyWatch works with the website closed in the deployed AWS environment. Its progress follows saved journey times; it does not continuously track a user's live device position.

## Repository structure

The application uses one root npm package with a shared TypeScript contract layer.

```text
WinterGrid/
├── frontend/
│   ├── auth/             # Cognito and local authentication UI
│   ├── components/       # Shared UI, weather and result panels
│   ├── maps/             # Interactive maps and location selection
│   ├── pages/            # Dashboard, planners, monitoring and account pages
│   ├── styles/           # Responsive application styles
│   ├── apiClient.ts      # Frontend API integration
│   └── main.tsx          # React application entry
├── backend/
│   ├── aws/              # Lambda handlers, DynamoDB, SNS and SAM template
│   ├── database/         # Repository abstraction and local storage
│   ├── planning/         # Scoring, forecast ranking and trip optimization
│   ├── providers/        # Weather, geocoding and routing adapters
│   ├── services/         # Accounts, plans, alerts and monitoring
│   ├── apiRoutes.ts      # Shared business API dispatch
│   └── server.ts         # Local HTTP server
├── shared/               # Validation schemas, types and shared contracts
├── tests/                # Unit, integration and browser tests
├── scripts/              # Build, validation and live verification scripts
├── amplify.jsonc         # Amplify production build configuration
├── .env.example          # Environment variable reference
├── package.json          # Scripts and dependencies
└── README.md
```

`screenshots/` is the intended location for the public screenshots added to this README. Internal deployment notes and private local data are not required for cloning and running the project.

## API reference

All routes below use the prefix `/api/v1`. The AWS API exposes health and preflight requests publicly. Protected business requests require a valid Cognito access token. Local development uses its own session mechanism.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/health` | API health |
| GET, PATCH | `/me` | Personal profile, preferences and service status |
| GET | `/places?q=...` | Place search |
| GET | `/locality?lat=...&lon=...` | Reverse geocoding |
| GET | `/forecast?lat=...&lon=...&current=1` | Environmental forecasts |
| POST | `/analyze/road` | FogGuard analysis |
| POST | `/analyze/outdoor` | SmogSense analysis |
| POST | `/analyze/trip` | TripShield analysis |
| GET, POST | `/plans` | List or save personal plans |
| GET, PATCH, DELETE | `/plans/{id}` | Read, update or remove a plan |
| POST | `/plans/{id}/monitor` | Manage plan monitoring |
| POST | `/plans/{id}/refresh` | Trigger an immediate plan check |
| GET | `/alerts` | List personal alerts |
| GET, PATCH | `/alerts/{id}` | Read or update alert status |

Example local health check:

```bash
curl http://localhost:5173/api/v1/health
```

Inputs are validated using shared schemas. Access to protected records is scoped by authenticated user identity. The primary request/response contract is defined in the shared schemas and backend routes.

## Data model

| DynamoDB table | Data stored |
| --- | --- |
| Directory | User profiles, preferences and notification opt-in state |
| Forecasts | Cached weather and air-quality provider responses |
| Plans | Saved plan inputs, revisions, recommendations, monitoring checks and control records |
| Notices | Persistent alerts, read state and delivery metadata |

```mermaid
flowchart TB
    U["Authenticated user"] --> P["Directory profile"]
    P --> S["Personal plans"]
    S --> R["Monitoring state and next check"]
    F["Forecast cache"] --> R
    R --> N["Notice records"]
    P --> C["Confirmed email preferences"]
    C --> E["Private SNS subscription"]
    N -->|Eligible notification| E
```

Plans and notices are partitioned by owner identity. Conditional writes and DynamoDB transactions protect revisions, refresh leases, notification deduplication and email rate-limit counters. The sparse `ByDue` index allows background processing to select plans that need attention without scanning every user's plan on each scheduler tick.

## Cloud deployment

The current production application includes both the frontend and serverless backend. Deploying your own environment is optional; local development can be completed without AWS.

### Frontend deployment

- Connect a fork or repository to AWS Amplify Hosting.
- Use the production build configuration in `amplify.jsonc`.
- The build runs `npm ci` and `npm run build`.
- Publish the frontend output from `dist/frontend`.
- Configure SPA fallback to `index.html`.

Production frontend configuration uses the following public build-time variables:

| Variable | Purpose |
| --- | --- |
| `VITE_APP_MODE=aws` | Enable Cognito-based AWS mode |
| `VITE_API_BASE_URL` | API endpoint from the deployed backend |
| `VITE_USER_POOL_ID` | Cognito user pool ID |
| `VITE_CLIENT_ID` | Cognito app client ID |

### Backend deployment

The serverless infrastructure is defined in `backend/aws/template.yaml`. Use an AWS account, suitable IAM permissions, AWS CLI and AWS SAM CLI for an independent deployment.

Validate and build the template from the repository root.

```bash
sam validate --lint --template-file backend/aws/template.yaml
sam build --template-file backend/aws/template.yaml
```

For deployment, configure your own private artifact storage, AWS region, frontend origin and stack parameters. Review a SAM/CloudFormation change set before executing it, particularly any resource replacements or changes to authentication, storage or notification settings.

The existing production configuration uses Sydney, restricted CORS, background scheduling and public opt-in email notifications with bounded rate limits. Do not reuse another deployment's resource identifiers or credentials. Enable email and scheduled monitoring only after reviewing your account's costs, limits and configuration.

## Testing and verification

At the **20 December 2026** development checkpoint, the project reported **78/78 passing automated tests across 12 test files**.

| Verification | Recorded result |
| --- | --- |
| Unit and integration suite | 78/78 passed |
| Earlier local browser end-to-end suite | 17 passed |
| TypeScript, ESLint and production build | Passed |
| AWS scheduled execution verification | 6 consecutive successful test ticks |
| API Gateway during the recorded Phase 7 test window | 288 requests, zero HTTP 5xx responses |
| Closed-browser plan refresh | Verified in the deployed environment |
| SNS opt-in, real email receipt and unsubscribe | Verified with a consenting test account |
| Production authentication UI | Desktop and mobile-sized browser checks passed |
| Public rollout and global limits | Automated transaction and isolation checks passed |

These results describe specific development and verification sessions. They do not represent a permanent uptime, load-capacity or security guarantee. The latest frontend-only refinements passed automated checks and Amplify builds; a complete repeat of authenticated browser testing after those refinements remains useful. New-user display-name registration and existing-user name persistence also warrant a live authenticated spot-check.

## Security, privacy and cost controls

- Cognito authentication and JWT validation for protected production requests.
- Authorization scoped to the authenticated user's records.
- Restricted production CORS.
- Private encrypted S3 deployment artifacts and scoped IAM policies.
- Explicit verified-email opt-in, per-user SNS topics and subscription confirmation.
- Conditional writes to prevent duplicate alerts, overlapping refreshes and lost updates.
- Refresh only plans that are due, with forecast caching and retry handling.
- Email publishing limits of **10 per user per hour**, **100 globally per day**, and **900 globally per month** in the documented production configuration.
- Accessible password controls, responsive layouts and reduced-motion support for loading indicators.

The project was built and deployed under an AWS Free Plan with usage-conscious safeguards. Cloud resources and external providers have limits, and usage may consume available credits. Review current AWS pricing and provider terms for any independent deployment.

## Limitations and future scope

### Current limitations

- Forecast quality and route availability depend on external data coverage.
- Road durations do not include live traffic or guaranteed real-time road closures.
- The environmental model is experimental and cannot guarantee safer travel or medical outcomes.
- Navigation and planning do not replace official warnings or professional judgment.
- A successful SNS publish confirms the service accepted the message; it does not independently confirm inbox delivery.
- Previously issued access tokens may remain valid at API Gateway until their configured expiry after browser logout. Further token-lifetime hardening and security review are planned.
- Production-scale load testing and a comprehensive security audit have not been completed.

### Future scope

- Live traffic and closure integration.
- Historical forecast validation and refinement of environmental scores.
- Regional calibration and support for additional seasonal hazards.
- More notification preferences and browser push notifications.
- Multilingual accessibility improvements.
- Mobile application experience.
- Provider capacity planning, API optimization and larger-scale performance testing.

## Contributing and credits

WinterGrid was developed as a working software project for the **WeMakeDevs AWS Winter Hacks — Bharat Builds Tour**.

- **Team members:** [Vikhyat Singh](https://github.com/Vikhyat-Singh12) · [Kriti Yadav](https://github.com/Kride024)
- **Institution:** Madan Mohan Malaviya University of Technology, Gorakhpur.
- **AI-assisted development:** OpenAI Codex/ChatGPT and Google Gemini/Antigravity were used during the development workflow.
- **Data and open-source credits:** Open-Meteo, CAMS, Photon, OSRM, OpenStreetMap contributors, Leaflet and the libraries listed in the project's dependency manifest.

To suggest an improvement, open a GitHub issue with the expected behavior, actual behavior and steps to reproduce. Contributors can use a separate branch and run the local lint, typecheck and test suite before proposing changes. Any usage or redistribution must follow the repository's applicable license terms and the terms of its upstream data providers; check the repository's license before reusing code.

## License

This project is licensed under the MIT License. See the [LICENSE](LICENSE) file for full details.

---

**WinterGrid — Plan Smarter. Travel Safer. Stay Ahead of Winter.**

[Visit the live application](https://wintergrid.amplify.app/) · [Explore the source](https://github.com/Vikhyat-Singh12/WinterGrid)