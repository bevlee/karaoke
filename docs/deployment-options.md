# Karaoke App — Deployment Options

A summary of deployment and preview options, from simplest local setup to production-grade hosting.

---

## Option 1 — Tailscale (Simplest, No AWS)

Install [Tailscale](https://tailscale.com) on your Mac and phone. Your Mac gets a stable private IP that's reachable from your phone on any network, not just your home Wi-Fi.

**Setup:**
1. Install Tailscale on Mac and phone, sign in to the same account
2. Run the app locally as usual
3. Open `http://<your-mac-tailscale-ip>:5173` on your phone

**Pros:** Free, works outside the home network, zero infrastructure to manage.  
**Best for:** Day-to-day testing during development.

---

## Option 2 — ngrok / Cloudflare Tunnel

Expose your local dev server to the public internet instantly with a single command.

```bash
ngrok http 5173
```

This gives you a public HTTPS URL that tunnels straight to your local machine.

**Pros:** Zero setup, HTTPS out of the box, great for quick demos.  
**Cons:** URL changes on every restart (unless you're on a paid plan).  
**Best for:** Short-lived demos or sharing with someone remotely.

---

## Option 3 — Docker on Home Server / NAS / Raspberry Pi

Run the app as a Docker container on an always-on machine at home (NAS, old PC, Raspberry Pi, etc.).

**Setup:**
- Access by IP on your home network
- For external access: add [DuckDNS](https://www.duckdns.org) for a free dynamic hostname + a Cloudflare Tunnel for HTTPS

**Pros:** No AWS costs, full control, good for home use.  
**Cons:** Requires always-on hardware; external access takes a bit of configuration.  
**Best for:** Permanent home hosting without any cloud spend.

---

## Option 4 — AWS EC2 + ECR *(Recommended for Always-On)*

The most robust self-managed option. Push a Docker image to ECR and run it on an EC2 instance.

**Architecture:**
- **ECR** stores your Docker images
- **EC2** (t3.small, ~$15–20/month) pulls the latest image and runs the container
- **EBS volume** mounted at `/app/server/cache` for downloaded videos (~100 GB ≈ $8/month)
- **Route 53** or the EC2 public IP for DNS/access

**Deployment flow:**

```bash
# build.sh / GitHub Action
docker build -t karaoke .
docker tag karaoke <account>.dkr.ecr.<region>.amazonaws.com/karaoke:latest
docker push <account>.dkr.ecr.<region>.amazonaws.com/karaoke:latest

# deploy.sh — SSH into EC2 and restart
ssh ec2-user@<ec2-ip> "docker pull ... && docker-compose up -d"
```

**Pros:** Full control, persistent storage, predictable cost.  
**Cons:** You manage the EC2 instance (patching, uptime).  
**Best for:** Always-on production access once the app is stable.

---

## Option 5 — AWS App Runner or ECS Fargate

Fully managed container hosting — no EC2 to provision or maintain.

**Setup:**
- Push image to ECR
- App Runner or Fargate auto-deploys on each new image push
- Persistent storage via an EFS mount

**Pros:** Zero server management, auto-scaling, simple deployment.  
**Cons:** Slightly more expensive than a comparable EC2 instance; EFS adds latency vs EBS.  
**Best for:** If you want AWS-grade reliability without managing infrastructure.

---

## Recommendation

| Stage | Option |
|---|---|
| Development & testing | **Option 1 — Tailscale** |
| Quick demos | **Option 2 — ngrok** |
| Always-on, production | **Option 4 — EC2 + ECR** |

Start with **Tailscale** during development — it's free, instant, and works from anywhere. Once the app is stable and you want permanent external access, migrate to **EC2 + ECR**.
