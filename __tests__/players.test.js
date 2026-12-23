import { jest } from '@jest/globals'
import request from 'supertest'
import express from 'express'

// Mock the database pool before importing the router
jest.unstable_mockModule('../db.js', () => ({
  default: { query: jest.fn() },
}))

// Mock auth middleware: authenticate passes, requireAdmin passes by default
const authenticate = jest.fn((req, res, next) => next())
const requireAdmin = jest.fn((req, res, next) => next())

jest.unstable_mockModule('../middleware/auth.js', () => ({
  authenticate,
  requireAdmin,
}))

const { default: pool } = await import('../db.js')
const { default: router } = await import('../routes/players.js')

const app = express()
app.use(express.json())
app.use('/players', router)

beforeEach(() => {
  jest.clearAllMocks()
  authenticate.mockImplementation((req, res, next) => next())
  requireAdmin.mockImplementation((req, res, next) => next())
})

describe('GET /players', () => {
  it('returns paginated players with default pagination', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ count: '25' }] }) // count query
      .mockResolvedValueOnce({
        rows: [{ id: 1, name: 'Virat', role: 'Batsman', team: 'India' }],
      })

    const res = await request(app).get('/players')

    expect(res.status).toBe(200)
    expect(res.body.player).toHaveLength(1)
    expect(res.body.pagination).toEqual({
      total: 25,
      page: 1,
      limit: 10,
      totalPages: 3,
    })
  })

  it('applies search, role, and team filters', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ count: '1' }] })
      .mockResolvedValueOnce({ rows: [{ id: 2, name: 'Rohit', team: 'India' }] })

    await request(app).get('/players?search=roh&role=Batsman&team=India')

    const countCall = pool.query.mock.calls[0]
    expect(countCall[0]).toContain('WHERE')
    expect(countCall[1]).toEqual(['%roh%', 'Batsman', 'India'])
  })

  it('uses whitelisted sort column and rejects injection attempts', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ count: '1' }] })
      .mockResolvedValueOnce({ rows: [] })

    await request(app).get('/players?sortBy=id;DROP TABLE players&order=desc')

    const dataCall = pool.query.mock.calls[1]
    // sortBy is not in the SORTABLE map, so it falls back to p.id
    expect(dataCall[0]).toContain('ORDER BY p.id DESC')
    expect(dataCall[0]).not.toContain('DROP TABLE')
  })

  it('supports sorting by joined column ft.price', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ count: '1' }] })
      .mockResolvedValueOnce({ rows: [] })

    await request(app).get('/players?sortBy=price&order=asc')

    const dataCall = pool.query.mock.calls[1]
    expect(dataCall[0]).toContain('ORDER BY ft.price ASC')
  })

  it('clamps limit to max 100 and page to min 1', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ count: '0' }] })
      .mockResolvedValueOnce({ rows: [] })

    const res = await request(app).get('/players?page=-5&limit=999')

    expect(res.body.pagination.page).toBe(1)
    expect(res.body.pagination.limit).toBe(100)
  })

  it('returns 500 when the database throws', async () => {
    pool.query.mockRejectedValueOnce(new Error('DB down'))

    const res = await request(app).get('/players')

    expect(res.status).toBe(500)
    expect(res.body.message).toBe('server error')
  })
})

describe('GET /players/meta', () => {
  it('returns distinct teams and roles', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ team: 'India' }, { team: 'Australia' }] })
      .mockResolvedValueOnce({ rows: [{ role: 'Batsman' }, { role: 'Bowler' }] })

    const res = await request(app).get('/players/meta')

    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      teams: ['India', 'Australia'],
      roles: ['Batsman', 'Bowler'],
    })
  })
})

describe('GET /players/:id', () => {
  it('returns the player when found', async () => {
    pool.query.mockResolvedValueOnce({
      rowCount: 1,
      rows: [{ id: 1, name: 'Virat' }],
    })

    const res = await request(app).get('/players/1')

    expect(res.status).toBe(200)
    expect(res.body.user.name).toBe('Virat')
    expect(res.body.message).toBe('User fetched successfully')
  })

  it('returns 404 when the player does not exist', async () => {
    pool.query.mockResolvedValueOnce({ rowCount: 0, rows: [] })

    const res = await request(app).get('/players/999')

    expect(res.status).toBe(404)
    expect(res.body.message).toBe('such player does not exist')
  })

  it('returns 400 when id is not a number', async () => {
    const res = await request(app).get('/players/abc')

    expect(res.status).toBe(400)
    expect(res.body.message).toBe('must send the id')
  })
})

describe('POST /players', () => {
  const validBody = {
    name: 'Virat',
    role: 'Batsman',
    team: 'India',
    matches: 100,
    runs: 5000,
    wickets: 10,
    base_price: 20000000,
  }

  it('creates a player and sets is_foreign_player=false for India', async () => {
    pool.query.mockResolvedValueOnce({
      rows: [{ id: 1, ...validBody, is_foreign_player: false }],
    })

    const res = await request(app).post('/players').send(validBody)

    expect(res.status).toBe(201)
    expect(res.body.player.is_foreign_player).toBe(false)
    expect(pool.query.mock.calls[0][1][7]).toBe(false)
  })

  it('sets is_foreign_player=true for non-India teams', async () => {
    pool.query.mockResolvedValueOnce({
      rows: [{ id: 2, ...validBody, team: 'Australia', is_foreign_player: true }],
    })

    const res = await request(app)
      .post('/players')
      .send({ ...validBody, team: 'Australia' })

    expect(res.status).toBe(201)
    expect(pool.query.mock.calls[0][1][7]).toBe(true)
  })

  it('returns 400 when required fields are missing', async () => {
    const res = await request(app).post('/players').send({ name: 'Virat' })

    expect(res.status).toBe(400)
    expect(res.body.message).toContain('are required')
  })

  it('returns 500 when stats are negative', async () => {
    const res = await request(app)
      .post('/players')
      .send({ ...validBody, runs: -1 })

    expect(res.status).toBe(500)
    expect(res.body.message).toBe('stats can not be negative')
  })

  it('calls requireAdmin middleware', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1 }] })

    await request(app).post('/players').send(validBody)

    expect(requireAdmin).toHaveBeenCalled()
  })
})

describe('PUT /players/:id', () => {
  const validBody = {
    name: 'Virat',
    role: 'Batsman',
    team: 'India',
    matches: 100,
    runs: 5000,
    wickets: 10,
    base_price: 20000000,
  }

  it('updates an existing player', async () => {
    pool.query.mockResolvedValueOnce({
      rowCount: 1,
      rows: [{ id: 1, ...validBody }],
    })

    const res = await request(app).put('/players/1').send(validBody)

    expect(res.status).toBe(200)
    expect(res.body.message).toBe('Player Updated successfully')
  })

  it('returns 404 when the player is not found', async () => {
    pool.query.mockResolvedValueOnce({ rowCount: 0, rows: [] })

    const res = await request(app).put('/players/999').send(validBody)

    expect(res.status).toBe(404)
    expect(res.body.message).toBe('Player not found')
  })

  it('returns 400 when id is invalid', async () => {
    const res = await request(app).put('/players/abc').send(validBody)

    expect(res.status).toBe(400)
    expect(res.body.message).toBe('Id is required')
  })
})

describe('DELETE /players/:id', () => {
  it('deletes an existing player', async () => {
    pool.query.mockResolvedValueOnce({ rowCount: 1, rows: [] })

    const res = await request(app).delete('/players/1')

    expect(res.status).toBe(200)
    expect(res.body.message).toBe('Deleted successfully')
  })

  it('returns 404 when the player is not found', async () => {
    pool.query.mockResolvedValueOnce({ rowCount: 0, rows: [] })

    const res = await request(app).delete('/players/999')

    expect(res.status).toBe(404)
    expect(res.body.message).toBe('Player not found')
  })

  it('returns 400 when id is invalid', async () => {
    const res = await request(app).delete('/players/abc')

    expect(res.status).toBe(400)
  })
})