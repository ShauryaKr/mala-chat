# Recipe Fly.io uses to run the translator in the cloud.
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production

# Install the libraries first, so rebuilds are quick when only the code changes.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY index.mjs translator.mjs ./

# Don't run as the all-powerful user.
USER node

# The keys are not in this file. Fly adds them while the program runs.
CMD ["node", "index.mjs"]
