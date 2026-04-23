# Kubernetes Manifests — state-service

These manifests deploy the **state-service** to OKE (Oracle Kubernetes Engine).
The Mac-local server is not deployed to the cluster — it runs on your Mac and connects outbound to the state-service.

## Architecture

```
Phone/Browser → karaoke.beta.bevsoft.com → state-service (OKE)
                                                   ↕ wss
                                            Mac (127.0.0.1 only)
```

## Build & Deploy

### Prerequisites
- Docker buildx enabled: `docker buildx create --use` (once only)
- Logged in to Docker Hub: `docker login`
- `kubectl` pointing at your OKE cluster

### 1. Build and push multi-arch image

OKE runs ARM64 hosts — images must target both `linux/arm64` and `linux/amd64`.

```bash
export DOCKER_USER=bevdev1

# Build the remote/ frontend first (outputs to state-service/public/)
npm run build:remote

# Build and push state-service image
docker buildx build \
  --platform linux/amd64,linux/arm64 \
  -t $DOCKER_USER/karaoke-state:0.1 \
  --push \
  -f state-service/Dockerfile \
  .
```

### 2. Apply manifests

```bash
# First time only
kubectl apply -f k8s/namespace.yaml
kubectl apply -f k8s/secret.yaml   # edit YOUTUBE_API_KEY first

# Every deploy
kubectl apply -f k8s/deployment.yaml
kubectl apply -f k8s/service.yaml
kubectl apply -f k8s/ingress.yaml
```

### 3. Verify

```bash
kubectl get pods -n karaoke -w
kubectl get ingress -n karaoke
kubectl logs -n karaoke -l app=karaoke -f
```

### 4. Connect the Mac app

Set `STATE_SERVICE_URL` when running the Mac server:

```bash
STATE_SERVICE_URL=wss://karaoke.beta.bevsoft.com npm run dev --prefix server
```

The Mac server connects outbound to the state-service on startup and sends `role: 'mac'`.

## TLS

`bevsoft-wildcard-tls` already exists in the cluster and covers `*.bevsoft.com`.
If it lives in a different namespace, copy it across:

```bash
kubectl get secret bevsoft-wildcard-tls -n SOURCE_NS -o yaml | \
  sed 's/namespace: SOURCE_NS/namespace: karaoke/' | \
  kubectl apply -f -
```

## Update image tag

Edit the `image:` field in `k8s/deployment.yaml` and re-apply:

```bash
kubectl apply -f k8s/deployment.yaml
kubectl rollout status deployment/karaoke -n karaoke
```
