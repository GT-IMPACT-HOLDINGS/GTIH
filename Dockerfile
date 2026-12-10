# 1. Switch from alpine to bookworm-slim (Debian) for Playwright compatibility
FROM node:22-bookworm-slim

# 2. Set a global path for Playwright so both root (build) and node (runtime) find it
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

# 3. Set the working directory inside the container
WORKDIR /app

# 4. Copy dependency files first (optimizes Docker layer caching)
COPY package*.json ./

# 7. Copy the rest of your application code
COPY . .

# 5. Copy the rest of your application code
#COPY scripts/ ./scripts/

# 5. Install Node dependencies
RUN npm install

# 6. Install Chromium AND its required Linux system libraries during the image build
RUN npx playwright install --with-deps chromium

# 8. Grant the non-root 'node' user ownership of both the app and browser folders
RUN chown -R node:node /app /ms-playwright

# 9. Switch to the non-root user for security
USER node

# 10. Inform Docker which port the app listens on at runtime
EXPOSE 8080

# 11. Start your application
CMD ["sh", "-c", "npm start"]
