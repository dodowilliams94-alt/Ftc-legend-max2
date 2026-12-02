# FTC legend

Real-time multi-user WhatsApp-style messaging website based on your exact plan.

## Features Implemented

- Real-time multi-user chat (Socket.io)
- Account ranks: Common → Developer → Creator
- Special passwords (Drill, Hole, Doom, Bluey/Pottah)
- Friend requests
- Online status
- Carrot AI chatbot
- Notes section with your exact subjects
- Support page with Zenith Bank 2001930858
- Video call password gate
- Developer & Creator admin powers
- Remove users (“Fuck you!” notification)
- Download personal `.sav` file
- Loading screen (1–100% ≈ 30 seconds)
- Profile system

## How to Run

### 1. Install dependencies
```bash
cd ftc-legend-multi
npm install
```

### 2. Start the server
```bash
npm start
```

### 3. Open in browser
Go to: **http://localhost:3000**

Open the same address on multiple phones/computers (or different browser tabs) to test real multi-user chat.

## Special Logins

| Password   | Rank      | Effect                          |
|------------|-----------|---------------------------------|
| `Drill`    | Common    | Normal entry password           |
| `Hole`     | Developer | Gives Developer powers          |
| `Doom`     | Creator   | Highest rank (only one needed)  |
| `Bluey` or `Pottah` | - | Unlocks Video Call          |

## .sav File
After logging in, go to **Me** tab → **Download .sav File**  
This downloads your account data as requested in the original plan.

## Project Structure
```
ftc-legend-multi/
├── public/           ← Frontend
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── server.js         ← Backend + real-time
├── package.json
└── data.json         ← Created automatically (users & messages)
```

Enjoy your FTC legend!
