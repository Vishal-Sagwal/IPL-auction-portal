import { jest } from '@jest/globals'
import request from 'supertest'
import express from 'express'

jest.unstable_mockModule('../db.js', () => ({
  default: { query: jest.fn() },
}))

const authenticate = jest.fn((req, res, next) => next())
const requireAdmin = jest.fn((req, res, next) => next())

jest.unstable_mockModule('../middleware/auth.js', () => ({
  authenticate,
  requireAdmin,
}))

const { default: pool } = await import('../db.js')
const { default: router } = await import('../routes/franchises.js')

const app = express()
app.use(express.json())
app.use('/franchises', router)

beforeEach(() => {
  jest.clearAllMocks()
  authenticate.mockImplementation((req, res, next) => next())
  requireAdmin.mockImplementation((req, res, next) => next())
})

describe('GET /franchises', () => {
  it('returns paginated franchises with valid pagination', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ count: '12' }] })
      .mockResolvedValueOnce({
        rows: [{ id: 1, name: 'Mumbai Indians', owner: 'Ambani' }],
      })

    const res = await request(app).get('/franchises?page=1&limit=5')

    expect(res.status).toBe(200)
    expect(res.body.franchises).toHaveLength(1)
    expect(res.body.pagination).toEqual({
      total: 12,
      page: 1,
      limit: 5,
      totalPages: 3,
    })
  })

  it('applies search, owner, and name filters', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ count: '1' }] })
      .mockResolvedValueOnce({ rows: [] })

    await request(app).get('/franchises?search=mum&owner=Ambani&name=MI')

    const countCall = pool.query.mock.calls[0]
    expect(countCall[0]).toContain('WHERE')
    expect(countCall[1]).toEqual(['%mum%', 'Ambani', 'MI'])
  })

  it('falls back to id ASC for an invalid sortBy', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ count: '0' }] })
      .mockResolvedValueOnce({ rows: [] })

    await request(app).get('/franchises?sortBy=id;DROP TABLE franchises')

    const dataCall = pool.query.mock.calls[1]
    expect(dataCall[0]).toContain('ORDER BY id ASC')
    expect(dataCall[0]).not.toContain('DROP TABLE')
  })

  it('sorts by a whitelisted column with DESC', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ count: '0' }] })
      .mockResolvedValueOnce({ rows: [] })

    await request(app).get('/franchises?sortBy=budget&order=desc')

    const dataCall = pool.query.mock.calls[1]
    expect(dataCall[0]).toContain('ORDER BY budget DESC')
  })

  it('returns 500 when the database throws', async () => {
    pool.query.mockRejectedValueOnce(new Error('DB down'))

    const res = await request(app).get('/franchises')

    expect(res.status).toBe(500)
    expect(res.body.message).toBe('server error')
  })
})

describe('GET /franchises/:id', () => {
  it('returns the franchise when found', async () => {
    pool.query.mockResolvedValueOnce({
      rowCount: 1,
      rows: [{ id: 1, name: 'Mumbai Indians' }],
    })

    const res = await request(app).get('/franchises/1')

    expect(res.status).toBe(200)
    expect(res.body.franchise.name).toBe('Mumbai Indians')
    expect(res.body.message).toBe('franchise fetched successfully')
  })

  it('returns 404 when the franchise does not exist', async () => {
    pool.query.mockResolvedValueOnce({ rowCount: 0, rows: [] })

    const res = await request(app).get('/franchises/999')

    expect(res.status).toBe(404)
    expect(res.body.message).toBe('such franchise does not exist')
  })

  it('returns 400 when id is not a number', async () => {
    const res = await request(app).get('/franchises/abc')

    expect(res.status).toBe(400)
    expect(res.body.message).toBe('must send the id')
  })
})

describe('POST /franchises', () => {
  const validBody = {
    name: 'Mumbai Indians',
    owner: 'Ambani',
    coach: 'Mahela',
    budget: 10000000,
  }

  it('creates a franchise and sets remaining_budget equal to budget', async () => {
    pool.query.mockResolvedValueOnce({
      rows: [{ id: 1, ...validBody, remaining_budget: 10000000 }],
    })

    const res = await request(app).post('/franchises').send(validBody)

    expect(res.status).toBe(201)
    expect(res.body.franchise.remaining_budget).toBe(10000000)
    const params = pool.query.mock.calls[0][1]
    expect(params[3]).toBe(10000000) // budget
    expect(params[4]).toBe(10000000) // remaining_budget
  })

  it('trims string fields before insert', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1 }] })

    await request(app)
      .post('/franchises')
      .send({ ...validBody, name: '  MI  ', owner: ' Ambani ' })

    const params = pool.query.mock.calls[0][1]
    expect(params[0]).toBe('MI')
    expect(params[1]).toBe('Ambani')
  })

  it('returns 400 when required fields are missing', async () => {
    const res = await request(app).post('/franchises').send({ name: 'MI' })

    expect(res.status).toBe(400)
    expect(res.body.message).toContain('are required')
  })

  it('returns 500 when budget is negative', async () => {
    const res = await request(app)
      .post('/franchises')
      .send({ ...validBody, budget: -1 })

    expect(res.status).toBe(500)
    expect(res.body.message).toBe('budget can not be negative')
  })

  it('calls requireAdmin middleware', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1 }] })

    await request(app).post('/franchises').send(validBody)

    expect(requireAdmin).toHaveBeenCalled()
  })
})

describe('PUT /franchises/:id', () => {
  const validBody = {
    name: 'Mumbai Indians',
    owner: 'Ambani',
    coach: 'Mahela',
    budget: 12000000,
  }

  it('updates an existing franchise', async () => {
    pool.query.mockResolvedValueOnce({
      rowCount: 1,
      rows: [{ id: 1, ...validBody, remaining_budget: 12000000 }],
    })

    const res = await request(app).put('/franchises/1').send(validBody)

    expect(res.status).toBe(200)
    expect(res.body.message).toBe('franchise Updated successfully')
  })

  it('returns 404 when the franchise is not found', async () => {
    pool.query.mockResolvedValueOnce({ rowCount: 0, rows: [] })

    const res = await request(app).put('/franchises/999').send(validBody)

    expect(res.status).toBe(404)
    expect(res.body.message).toBe('franchise not found')
  })

  it('returns 400 when id is invalid', async () => {
    const res = await request(app).put('/franchises/abc').send(validBody)

    expect(res.status).toBe(400)
    expect(res.body.message).toBe('Id is required')
  })

  it('returns 500 when budget is negative', async () => {
    const res = await request(app)
      .put('/franchises/1')
      .send({ ...validBody, budget: -5 })

    expect(res.status).toBe(500)
    expect(res.body.message).toBe('budget can not be negative')
  })
})

describe('DELETE /franchises/:id', () => {
  it('deletes an existing franchise', async () => {
    pool.query.mockResolvedValueOnce({ rowCount: 1, rows: [] })

    const res = await request(app).delete('/franchises/1')

    expect(res.status).toBe(200)
    expect(res.body.message).toBe('Deleted successfully')
  })

  it('returns 404 when the franchise is not found', async () => {
    pool.query.mockResolvedValueOnce({ rowCount: 0, rows: [] })

    const res = await request(app).delete('/franchises/999')

    expect(res.status).toBe(404)
    expect(res.body.message).toBe('franchise not found')
  })

  it('returns 400 when id is invalid', async () => {
    const res = await request(app).delete('/franchises/abc')

    expect(res.status).toBe(400)
  })
})