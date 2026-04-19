FROM node:20-alpine

WORKDIR /app

# Copy package info
COPY package*.json ./

# Install only production dependencies
RUN npm install --omit=dev

# Copy the server script
COPY server.js .

# Expose the WebSocket and HTTP status ports
EXPOSE 8080 8081

# Run the broker
CMD ["node", "server.js"]
