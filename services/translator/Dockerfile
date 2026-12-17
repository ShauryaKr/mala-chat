# Recipe Fly.io uses to run the translator in the cloud.
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production

# The small image has no list of trusted website certificates, and the audio
# library needs one to connect securely to LiveKit.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# Install the libraries first, so rebuilds are quick when only the code changes.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY index.mjs translator.mjs ./

# Don't run as the all-powerful user.
USER node

# The keys are not in this file. Fly adds them while the program runs.
CMD ["node", "index.mjs"]
